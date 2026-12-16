import type {
  ConnectWalletResult,
  CreateWalletResult,
  PasskeyKit,
  WalletCandidateLookup,
} from "passkey-kit";
import { getPublicConfig, type PublicConfig } from "../config";
import { AppWalletError } from "./errors";
import type { StoredSession, StoredWalletSummary } from "./storage";

export interface PasskeyEnvironment {
  supported: boolean;
  secureContext: boolean;
  originMatches: boolean;
  origin: string;
  expectedOrigin: string;
  reason?: "insecure_context" | "no_webauthn" | "origin_mismatch";
}

export async function getPasskeyEnvironment(): Promise<PasskeyEnvironment> {
  const config = getPublicConfig();
  if (typeof window === "undefined") {
    return {
      supported: false,
      secureContext: false,
      originMatches: false,
      origin: "",
      expectedOrigin: config.appOrigin,
      reason: "no_webauthn",
    };
  }
  const origin = window.location.origin;
  const secureContext = window.isSecureContext === true;
  const hasWebAuthn =
    typeof window.PublicKeyCredential !== "undefined" &&
    typeof navigator.credentials !== "undefined" &&
    typeof navigator.credentials.create === "function" &&
    typeof navigator.credentials.get === "function";
  const originMatches = origin === config.appOrigin;
  if (!originMatches) {
    return {
      supported: false,
      secureContext,
      originMatches,
      origin,
      expectedOrigin: config.appOrigin,
      reason: "origin_mismatch",
    };
  }
  if (!secureContext) {
    return {
      supported: false,
      secureContext,
      originMatches,
      origin,
      expectedOrigin: config.appOrigin,
      reason: "insecure_context",
    };
  }
  if (!hasWebAuthn) {
    return {
      supported: false,
      secureContext,
      originMatches,
      origin,
      expectedOrigin: config.appOrigin,
      reason: "no_webauthn",
    };
  }
  return {
    supported: true,
    secureContext,
    originMatches,
    origin,
    expectedOrigin: config.appOrigin,
  };
}

function assertBrowserOrigin(config: PublicConfig): void {
  if (typeof window === "undefined") {
    throw new AppWalletError("unsupported", "SSR_UNSUPPORTED");
  }
  if (window.location.origin !== config.appOrigin) {
    throw new AppWalletError("origin_mismatch", "ORIGIN_MISMATCH");
  }
  if (window.isSecureContext !== true) {
    throw new AppWalletError("unsupported", "INSECURE_CONTEXT");
  }
}

let kitPromise: Promise<PasskeyKit> | null = null;

/**
 * Lazily create the browser PasskeyKit singleton with IndexedDB storage of
 * public metadata only. No secret key or seed phrase exists anywhere.
 */
export async function getKit(): Promise<PasskeyKit> {
  if (typeof window === "undefined") {
    throw new AppWalletError("unsupported", "SSR_UNSUPPORTED");
  }
  const config = getPublicConfig();
  assertBrowserOrigin(config);
  if (!kitPromise) {
    kitPromise = (async () => {
      const [{ PasskeyKit }, { IndexedDBStorage }] = await Promise.all([
        import("passkey-kit"),
        import("passkey-kit/storage"),
      ]);
      return new PasskeyKit({
        rpcUrl: config.rpcUrl,
        networkPassphrase: config.networkPassphrase,
        walletWasmHash: config.walletWasmHash,
        rpId: config.rpId,
        allowedOrigins: [config.appOrigin],
        timeoutInSeconds: config.timeoutInSeconds,
        storage: new IndexedDBStorage(),
      });
    })();
  }
  try {
    return await kitPromise;
  } catch (error) {
    kitPromise = null;
    if (error instanceof AppWalletError) throw error;
    throw error;
  }
}

async function fetchWalletCandidates(keyId: string): Promise<WalletCandidateLookup> {
  let response: Response;
  try {
    response = await fetch("/api/wallet-candidates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ keyId }),
      cache: "no-store",
    });
  } catch {
    throw new AppWalletError("network", "NETWORK_ERROR");
  }
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (response.status === 404) {
    throw new AppWalletError("not_found", "WALLET_NOT_FOUND");
  }
  if (response.status === 429) {
    throw new AppWalletError("pending", "RATE_LIMITED");
  }
  if (!response.ok) {
    throw new AppWalletError("network", "INDEXER_ERROR");
  }
  if (data && typeof data === "object" && "lookup" in data) {
    return (data as { lookup: WalletCandidateLookup }).lookup;
  }
  throw new AppWalletError("network", "INDEXER_ERROR");
}

export async function createWalletWithKit(): Promise<CreateWalletResult> {
  const kit = await getKit();
  // Non-personal display labels only; no email or seed phrase is requested.
  return kit.createWallet("Rowtop Testnet", "rowtop-demo");
}

export async function confirmWalletCreationWithKit(
  created: CreateWalletResult,
  transactionHash: string,
): Promise<void> {
  const kit = await getKit();
  await kit.confirmWalletCreation(created, transactionHash);
}

export async function connectWalletWithKit(
  keyId?: string,
): Promise<{ keyId: string; contractId: string }> {
  const kit = await getKit();
  let result: ConnectWalletResult;
  const lookup = { getWalletCandidates: fetchWalletCandidates };
  if (keyId) {
    result = await kit.connectWallet({ keyId, ...lookup });
  } else {
    result = await kit.connectWallet(lookup);
  }
  return { keyId: result.keyIdBase64, contractId: result.contractId };
}

export async function readConnectedWallet(): Promise<StoredSession | null> {
  if (!kitPromise) return null;
  try {
    const kit = await kitPromise;
    if (kit.contractId && kit.keyId) {
      return { keyId: kit.keyId, contractId: kit.contractId };
    }
  } catch {
    // Kit was never initialized successfully.
  }
  return null;
}

export async function disconnectKit(): Promise<void> {
  if (!kitPromise) return;
  try {
    const kit = await kitPromise;
    kit.disconnect();
  } catch {
    // Nothing connected.
  }
}

/** Read public passkey metadata records persisted by passkey-kit's adapter. */
export async function listStoredWallets(): Promise<StoredWalletSummary[]> {
  if (typeof window === "undefined") return [];
  try {
    const { IndexedDBStorage } = await import("passkey-kit/storage");
    const records = await new IndexedDBStorage().getAll();
    return records
      .filter(
        (record) =>
          typeof record.keyId === "string" &&
          typeof record.contractId === "string" &&
          /^C[A-Z2-7]{55}$/.test(record.contractId),
      )
      .map((record) => ({
        keyId: record.keyId,
        contractId: record.contractId,
        ...(record.nickname ? { nickname: record.nickname } : {}),
        createdAt: record.createdAt,
        ...(record.lastUsedAt !== undefined ? { lastUsedAt: record.lastUsedAt } : {}),
      }))
      .sort((a, b) => (b.lastUsedAt ?? b.createdAt) - (a.lastUsedAt ?? a.createdAt));
  } catch {
    return [];
  }
}
