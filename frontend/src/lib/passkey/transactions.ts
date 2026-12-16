import type { AssembledTransaction } from "@stellar/stellar-sdk/contract";
import type { PasskeyKit } from "passkey-kit";
import { getPublicConfig } from "../config";
import { AppWalletError } from "./errors";

export function isContractAddress(value: string): boolean {
  return /^C[A-Z2-7]{55}$/.test(value);
}

/**
 * Build and simulate a SEP-41 USDC transfer from the connected smart wallet.
 * The transaction remains unsigned until the active wallet signs its auth
 * entries with `kit.sign(tx)`.
 */
export async function buildUsdcTransfer(
  from: string,
  to: string,
  amountStroops: bigint,
): Promise<AssembledTransaction<null>> {
  const config = getPublicConfig();
  const [{ SACClient }, { StrKey }] = await Promise.all([
    import("passkey-kit"),
    import("@stellar/stellar-sdk"),
  ]);
  if (!StrKey.isValidContract(from)) {
    throw new AppWalletError("validation", "INVALID_SENDER");
  }
  if (!StrKey.isValidContract(to)) {
    throw new AppWalletError("validation", "INVALID_RECIPIENT");
  }
  if (from === to) {
    throw new AppWalletError("validation", "SELF_TRANSFER");
  }
  if (amountStroops <= 0n) {
    throw new AppWalletError("validation", "INVALID_AMOUNT");
  }
  const sac = new SACClient({
    rpcUrl: config.rpcUrl,
    networkPassphrase: config.networkPassphrase,
  });
  const token = sac.getSACClient(config.usdcContractId);
  const tx = await token.transfer({ from, to, amount: amountStroops });
  if (!tx.built) {
    throw new AppWalletError("simulation", "NOT_BUILT");
  }
  const simulationError = getSimulationError(tx);
  if (simulationError) {
    throw simulationError;
  }
  return tx;
}

/**
 * SACClient returns an assembled transaction even when simulation fails (for
 * example insufficient USDC balance). Treat any simulation error as a hard
 * stop before asking the passkey to sign an unusable envelope.
 */
export function getSimulationError<T>(tx: AssembledTransaction<T>): AppWalletError | null {
  const simulation = tx.simulation as { error?: unknown } | undefined;
  if (!simulation || simulation.error === undefined || simulation.error === null) return null;
  const errorText =
    simulation.error instanceof Error
      ? simulation.error.message
      : String(simulation.error);
  const contractCode = errorText.match(/Error\(Contract, #(\d+)\)/)?.[1];
  return new AppWalletError(
    "simulation",
    contractCode ? `CONTRACT_${contractCode}` : "SIMULATION_FAILED",
    errorText,
  );
}

export async function signWithConnectedPasskey<T>(
  kit: PasskeyKit,
  tx: AssembledTransaction<T>,
): Promise<AssembledTransaction<T>> {
  if (!kit.contractId) {
    throw new AppWalletError("not_connected", "WALLET_NOT_CONNECTED");
  }
  return kit.sign(tx);
}

export function isEnvelopeExpired<T>(
  tx: AssembledTransaction<T>,
  nowMs: number = Date.now(),
): boolean {
  const bounds = tx.built?.timeBounds;
  if (!bounds || bounds.maxTime === "0") return false;
  const maxTime = Number(bounds.maxTime);
  if (!Number.isSafeInteger(maxTime)) return true;
  return maxTime <= Math.floor(nowMs / 1000);
}

/**
 * Extract the signed transaction XDR. The relayer path uses address-bound auth
 * entries, never envelope signatures; refuse to send if an envelope signature
 * unexpectedly exists.
 */
export function serializeSignedTransaction<T>(tx: AssembledTransaction<T>): string {
  if (!tx.built) {
    throw new AppWalletError("simulation", "NOT_BUILT");
  }
  if (tx.built.signatures.length !== 0) {
    throw new AppWalletError("validation", "ENVELOPE_SIGNATURE_DISALLOWED");
  }
  return tx.built.toXDR();
}

export function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function toBigIntResult(value: unknown): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isInteger(value)) return BigInt(value);
  if (typeof value === "string" && /^-?\d+$/.test(value)) return BigInt(value);
  throw new AppWalletError("simulation", "INVALID_BALANCE_RESULT");
}

/** Read the active wallet's USDC balance (in stroops/units) via simulation. */
export async function fetchUsdcBalance(account: string): Promise<bigint> {
  const config = getPublicConfig();
  if (!isContractAddress(account)) {
    throw new AppWalletError("validation", "INVALID_SENDER");
  }
  const { SACClient } = await import("passkey-kit");
  const sac = new SACClient({
    rpcUrl: config.rpcUrl,
    networkPassphrase: config.networkPassphrase,
  });
  const token = sac.getSACClient(config.usdcContractId);
  const tx = await token.balance({ id: account });
  return toBigIntResult(tx.result);
}
