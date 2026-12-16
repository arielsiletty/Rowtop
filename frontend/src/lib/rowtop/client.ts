import { Client, type AssembledTransaction } from "@stellar/stellar-sdk/contract";
import { StrKey, scValToNative, xdr } from "@stellar/stellar-sdk";
import { Server } from "@stellar/stellar-sdk/rpc";
import { Buffer } from "buffer";
import { getPublicConfig } from "../config";
import type { MessageLanguage } from "../passkey/errors";
import {
  normalizeLoan,
  type Loan,
  type OracleContract,
  type RawLoan,
  type RowtopContract,
} from "./abi";
import {
  describeActionFailure,
  describeRowtopError,
  describeUsdcError,
  RowtopActionError,
  type LoanErrorInfo,
} from "./errors";
import { MAX_PRICE_AGE_SECONDS, isValidOracleDecimals } from "./grams";
import { computeRepayPreview, type RepayPreview, type RepayPreviewFailure } from "./repay";

type RowtopSdkClient = Client & RowtopContract;
type OracleSdkClient = Client & OracleContract;

let rowtopClientPromise: Promise<RowtopSdkClient> | null = null;
let oracleClientPromise: Promise<OracleSdkClient> | null = null;
let serverSingleton: Server | null = null;

function getServer(): Server {
  if (!serverSingleton) {
    const config = getPublicConfig();
    serverSingleton = new Server(config.rpcUrl);
  }
  return serverSingleton;
}

export async function getRowtopClient(): Promise<RowtopSdkClient> {
  if (!rowtopClientPromise) {
    const config = getPublicConfig();
    rowtopClientPromise = Client.from<RowtopContract>({
      contractId: config.rowtopContractId,
      rpcUrl: config.rpcUrl,
      networkPassphrase: config.networkPassphrase,
    }) as Promise<RowtopSdkClient>;
    rowtopClientPromise.catch(() => {
      rowtopClientPromise = null;
    });
  }
  return rowtopClientPromise;
}

export async function getOracleClient(): Promise<OracleSdkClient> {
  if (!oracleClientPromise) {
    const config = getPublicConfig();
    oracleClientPromise = Client.from<OracleContract>({
      contractId: config.oracleContractId,
      rpcUrl: config.rpcUrl,
      networkPassphrase: config.networkPassphrase,
    }) as Promise<OracleSdkClient>;
    oracleClientPromise.catch(() => {
      oracleClientPromise = null;
    });
  }
  return oracleClientPromise;
}

export function isValidContractAddress(value: string): boolean {
  try {
    return StrKey.isValidContract(value);
  } catch {
    return false;
  }
}

function networkError(language: MessageLanguage): LoanErrorInfo {
  return {
    code: "RPC_UNAVAILABLE",
    title: language === "id" ? "RPC testnet tidak dapat dihubungi" : "Testnet RPC is unreachable",
    message:
      language === "id"
        ? "Permintaan ke Soroban RPC testnet gagal atau waktu habis."
        : "The request to Soroban testnet RPC failed or timed out.",
    nextStep:
      language === "id"
        ? "Periksa koneksi lalu muat ulang. Jangan mengirim ulang transaksi yang statusnya belum pasti."
        : "Check your connection and reload. Do not resubmit a transaction whose outcome is uncertain.",
    retryable: true,
    source: "network",
  };
}

function simulationFailedError(language: MessageLanguage, detail?: string): LoanErrorInfo {
  return {
    code: "SIMULATION_FAILED",
    title: language === "id" ? "Simulasi transaksi gagal" : "Transaction simulation failed",
    message:
      detail ||
      (language === "id"
        ? "Soroban RPC menolak simulasi sebelum prompt passkey."
        : "Soroban RPC rejected the simulation before the passkey prompt."),
    nextStep:
      language === "id"
        ? "Tidak ada yang ditandatangani. Muat ulang status pinjaman lalu periksa nominal dan peran dompet sebelum mencoba lagi."
        : "Nothing was signed. Reload the loan state, recheck amounts and wallet role, then try again.",
    retryable: true,
    source: "validation",
  };
}

export interface SimulationContractError {
  source: "rowtop" | "usdc" | "unknown";
  code: number;
  diagnostic?: string;
}

function errorTextFromSimulation(simulation: unknown): string | null {
  if (!simulation || typeof simulation !== "object") return null;
  const error = (simulation as { error?: unknown }).error;
  if (error === undefined || error === null) return null;
  return error instanceof Error ? error.message : String(error);
}

function eventTopics(event: unknown): { topics: unknown[]; data: unknown } | null {
  try {
    const raw = event as { event?: () => unknown };
    const contractEvent = raw.event?.() as {
      body?: () => { v0?: () => { topics?: () => xdr.ScVal[]; data?: () => xdr.ScVal } };
    };
    const body = contractEvent?.body?.()?.v0?.();
    if (!body) return null;
    const topics = (body.topics?.() ?? []).map((topic) => {
      try {
        return scValToNative(topic);
      } catch {
        return null;
      }
    });
    let data: unknown = null;
    try {
      data = body.data ? scValToNative(body.data()) : null;
    } catch {
      data = null;
    }
    return { topics, data };
  } catch {
    return null;
  }
}

function topicContractId(value: unknown): string | undefined {
  if (typeof value === "string") {
    try {
      if (StrKey.isValidContract(value)) return value;
    } catch {
      return undefined;
    }
  }
  if (value instanceof Uint8Array || Buffer.isBuffer(value)) {
    try {
      return StrKey.encodeContract(Buffer.from(value as Uint8Array));
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function simulationDiagnostics(simulation: unknown): {
  topContract?: string;
  diagnostic?: string;
} {
  if (!simulation || typeof simulation !== "object") return {};
  const events = (simulation as { events?: unknown[] }).events;
  if (!Array.isArray(events)) return {};
  let topContract: string | undefined;
  let diagnostic: string | undefined;
  for (const event of events) {
    const parsed = eventTopics(event);
    if (!parsed) continue;
    const [first, second] = parsed.topics;
    if (first === "fn_call" && !topContract) {
      const contract = topicContractId(second);
      if (contract) topContract = contract;
    }
    if (first === "error" && Array.isArray(parsed.data) && typeof parsed.data[0] === "string") {
      diagnostic = parsed.data[0];
    }
  }
  return {
    ...(topContract ? { topContract } : {}),
    ...(diagnostic ? { diagnostic } : {}),
  };
}

/**
 * Decode a simulation failure. The top-level contract is the first fn_call
 * diagnostic (a nested oracle/USDC failure surfaces through Rowtop's mapped
 * contract error code), so Rowtop actions map the code to the Rowtop error
 * table and include next-step guidance for the underlying cause.
 */
export function extractSimulationContractError(
  simulation: unknown,
  config: { rowtopContractId: string; usdcContractId: string },
): SimulationContractError | null {
  const text = errorTextFromSimulation(simulation);
  if (!text) return null;
  const match = text.match(/Error\(Contract,\s*#(\d+)\)/);
  if (!match) return null;
  const code = Number(match[1]);
  const { topContract, diagnostic } = simulationDiagnostics(simulation);
  let source: SimulationContractError["source"] = "unknown";
  if (topContract === config.rowtopContractId) source = "rowtop";
  else if (topContract === config.usdcContractId) source = "usdc";
  return { source, code, ...(diagnostic ? { diagnostic } : {}) };
}

export function simulationErrorInfo(
  tx: AssembledTransaction<unknown>,
  language: MessageLanguage,
): LoanErrorInfo | null {
  const text = errorTextFromSimulation(tx.simulation);
  if (!text) return null;
  const config = getPublicConfig();
  const decoded = extractSimulationContractError(tx.simulation, config);
  if (decoded) {
    if (decoded.source === "usdc") {
      return describeUsdcError(decoded.code, language, decoded.diagnostic);
    }
    // Rowtop wraps nested oracle/transfer errors in its own error codes; an
    // unidentified source still falls back to the Rowtop error table.
    return describeRowtopError(decoded.code, language);
  }
  return simulationFailedError(language, text);
}

function unwrapResult<T>(tx: AssembledTransaction<unknown>, language: MessageLanguage): T {
  const simulationInfo = simulationErrorInfo(tx, language);
  if (simulationInfo) throw new RowtopActionError(simulationInfo);
  let value: unknown;
  try {
    value = tx.result;
  } catch (error) {
    throw new RowtopActionError(
      simulationFailedError(language, error instanceof Error ? error.message : undefined),
    );
  }
  if (
    value &&
    typeof value === "object" &&
    "isErr" in value &&
    typeof (value as { isErr?: unknown }).isErr === "function"
  ) {
    const result = value as {
      isErr: () => boolean;
      unwrap: () => unknown;
      unwrapErr: () => { message?: string };
    };
    if (result.isErr()) {
      throw new RowtopActionError(simulationFailedError(language, result.unwrapErr()?.message));
    }
    return result.unwrap() as T;
  }
  return value as T;
}

function toBigIntValue(value: unknown): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isInteger(value)) return BigInt(value);
  if (typeof value === "string" && /^-?\d+$/.test(value)) return BigInt(value);
  throw new Error("Nilai kontrak bukan integer");
}

export async function fetchLoan(
  loanId: bigint,
  language: MessageLanguage = "id",
): Promise<Loan> {
  try {
    const client = await getRowtopClient();
    const tx = await client.get_loan({ loan_id: loanId });
    const raw = unwrapResult<RawLoan>(tx, language);
    if (!raw) throw new RowtopActionError(describeRowtopError(13, language));
    return normalizeLoan(raw, loanId);
  } catch (error) {
    if (error instanceof RowtopActionError) throw error;
    throw new RowtopActionError(networkError(language));
  }
}

export type GoldPriceUnavailableReason =
  | "missing"
  | "invalid"
  | "unsupported"
  | "future"
  | "stale"
  | "unavailable";

export interface GoldPriceFresh {
  status: "fresh";
  price: bigint;
  decimals: number;
  timestamp: bigint;
  ledgerTime: bigint;
  ageSeconds: bigint;
}

export interface GoldPriceUnavailable {
  status: GoldPriceUnavailableReason;
  price?: bigint;
  decimals?: number;
  timestamp?: bigint;
  ledgerTime?: bigint;
  ageSeconds?: bigint;
}

export type GoldPriceState = GoldPriceFresh | GoldPriceUnavailable;

async function fetchLedgerTime(): Promise<bigint> {
  try {
    const latest = await getServer().getLatestLedger();
    const closeTime = Number(latest.closeTime);
    if (Number.isFinite(closeTime) && closeTime > 0) return BigInt(Math.floor(closeTime));
  } catch {
    // Fall through to local wall clock; the contract remains the final judge.
  }
  return BigInt(Math.floor(Date.now() / 1000));
}

/**
 * Read the XAU price and compare its timestamp with the latest ledger close
 * time. The contract enforces the same 15 minute freshness window on-chain.
 */
export async function fetchGoldPrice(): Promise<GoldPriceState> {
  try {
    const [oracle, ledgerTime] = await Promise.all([getOracleClient(), fetchLedgerTime()]);
    const [priceTx, decimalsTx] = await Promise.all([
      oracle.lastprice({ asset: { tag: "Other", values: ["XAU"] } }),
      oracle.decimals(),
    ]);
    const priceSimError = (priceTx.simulation as { error?: unknown } | undefined)?.error;
    const decimalsSimError = (decimalsTx.simulation as { error?: unknown } | undefined)?.error;
    if (priceSimError || decimalsSimError) {
      return { status: "unavailable", ledgerTime };
    }
    let rawPrice: { price?: unknown; timestamp?: unknown } | null | undefined;
    let rawDecimals: unknown;
    try {
      rawPrice = priceTx.result as { price?: unknown; timestamp?: unknown } | null | undefined;
      rawDecimals = decimalsTx.result;
    } catch {
      return { status: "unavailable", ledgerTime };
    }
    if (!rawPrice) return { status: "missing", ledgerTime };
    let price: bigint;
    let timestamp: bigint;
    try {
      price = toBigIntValue(rawPrice.price);
      timestamp = toBigIntValue(rawPrice.timestamp);
    } catch {
      return { status: "invalid", ledgerTime };
    }
    const decimals = Number(rawDecimals);
    if (price <= 0n) return { status: "invalid", price, timestamp, ledgerTime };
    if (!isValidOracleDecimals(decimals)) {
      return { status: "unsupported", price, timestamp, ledgerTime };
    }
    const ageSeconds = ledgerTime - timestamp;
    if (ageSeconds < 0n) {
      return { status: "future", price, decimals, timestamp, ledgerTime, ageSeconds };
    }
    if (ageSeconds > MAX_PRICE_AGE_SECONDS) {
      return { status: "stale", price, decimals, timestamp, ledgerTime, ageSeconds };
    }
    return { status: "fresh", price, decimals, timestamp, ledgerTime, ageSeconds };
  } catch {
    return { status: "unavailable" };
  }
}

function latestLedgerOfTx(tx: AssembledTransaction<unknown>): number | null {
  const simulation = (tx as { simulation?: { latestLedger?: unknown } }).simulation;
  const latest = Number(simulation?.latestLedger);
  return Number.isSafeInteger(latest) && latest > 0 ? latest : null;
}

async function fetchLedgerCloseTime(ledgerSequence: number): Promise<bigint | null> {
  const response = await getServer().getLedgers({
    startLedger: ledgerSequence,
    pagination: { limit: 1 },
  });
  const ledger =
    response.ledgers.find((item) => item.sequence === ledgerSequence) ?? response.ledgers[0];
  if (!ledger || ledger.sequence !== ledgerSequence) return null;
  const closeTime = Number(ledger.ledgerCloseTime);
  if (!Number.isFinite(closeTime) || closeTime <= 0) return null;
  return BigInt(Math.floor(closeTime));
}

function quoteLedgerMismatchError(language: MessageLanguage): LoanErrorInfo {
  return {
    code: "QUOTE_LEDGER_MISMATCH",
    title: language === "id" ? "Quote belum konsisten" : "Quote is not consistent yet",
    message:
      language === "id"
        ? "Simulasi harga dan cicilan belum dibaca pada ledger RPC yang sama."
        : "The price and repayment simulations were not read from the same RPC ledger.",
    nextStep:
      language === "id"
        ? "Tidak ada yang ditandatangani. Coba muat pratinjau lagi beberapa saat lagi."
        : "Nothing was signed. Try loading the preview again in a moment.",
    retryable: true,
    source: "network",
  };
}

function repayPreviewFailureError(
  failure: RepayPreviewFailure,
  language: MessageLanguage,
): LoanErrorInfo {
  if (failure.kind === "invalid_amount") return describeRowtopError(19, language);
  if (failure.kind === "too_small") return describeRowtopError(22, language);
  if (failure.kind === "remaining_zero") return describeRowtopError(21, language);
  if (failure.kind === "invalid_snapshot") {
    return {
      code: "REPAY_PREVIEW_INVALID",
      title: language === "id" ? "Pratinjau cicilan tidak valid" : "Invalid repayment preview",
      message:
        language === "id"
          ? "Data simulasi cicilan tidak konsisten dengan sisa pinjaman."
          : "The simulated repayment does not match the remaining loan balance.",
      nextStep:
        language === "id"
          ? "Muat ulang detail pinjaman lalu hitung pratinjau baru."
          : "Reload the loan detail and calculate a fresh preview.",
      retryable: true,
      source: "validation",
    };
  }
  if (failure.kind === "price") {
    const codeByReason: Record<typeof failure.reason, number> = {
      missing: 4,
      invalid: 5,
      unsupported: 8,
      future: 6,
      stale: 7,
      unavailable: 3,
    };
    return describeRowtopError(codeByReason[failure.reason], language);
  }
  return describeRowtopError(3, language);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface RepayPreviewInput {
  loanId: bigint;
  amount: bigint;
  remainingUg: bigint;
  toleranceBps: number;
  language?: MessageLanguage;
}

/**
 * Build a repayment preview from task-02 read/simulation rules:
 * quote(amount), oracle.lastprice(XAU), oracle.decimals(), and a repay(...,
 * min_ug = 0) simulation must all succeed on the same latestLedger, then the
 * close time of that ledger is read through getLedgers for price age and the
 * 15-minute freshness rule. The actual `min_ug` is attached later and the
 * action is simulated again before signing.
 */
export async function fetchRepayPreview(input: RepayPreviewInput): Promise<RepayPreview> {
  const language = input.language ?? "id";
  const attempts = 3;
  let lastFailure: "mismatch" | "ledger_time" | null = null;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    let quoteTx: AssembledTransaction<unknown>;
    let priceTx: AssembledTransaction<unknown>;
    let decimalsTx: AssembledTransaction<unknown>;
    let repayTx: AssembledTransaction<unknown>;
    try {
      const [rowtop, oracle] = await Promise.all([getRowtopClient(), getOracleClient()]);
      const [rawQuote, rawPrice, rawDecimals, rawRepay] = await Promise.all([
        rowtop.quote({ amount: input.amount }),
        oracle.lastprice({ asset: { tag: "Other", values: ["XAU"] } }),
        oracle.decimals(),
        rowtop.repay({
          loan_id: input.loanId,
          amount: input.amount,
          min_ug: 0n,
        }),
      ]);
      quoteTx = rawQuote as unknown as AssembledTransaction<unknown>;
      priceTx = rawPrice as unknown as AssembledTransaction<unknown>;
      decimalsTx = rawDecimals as unknown as AssembledTransaction<unknown>;
      repayTx = rawRepay as unknown as AssembledTransaction<unknown>;
    } catch (error) {
      if (error instanceof RowtopActionError) throw error;
      throw new RowtopActionError(networkError(language));
    }

    try {
      const quoteError = simulationErrorInfo(quoteTx, language);
      if (quoteError) throw new RowtopActionError(quoteError);
      const priceError = simulationErrorInfo(priceTx, language);
      if (priceError) throw new RowtopActionError(priceError);
      const decimalsError = simulationErrorInfo(decimalsTx, language);
      if (decimalsError) throw new RowtopActionError(decimalsError);
      const repayError = simulationErrorInfo(repayTx, language);
      if (repayError) throw new RowtopActionError(repayError);

      const ledgers = [quoteTx, priceTx, decimalsTx, repayTx].map(latestLedgerOfTx);
      if (ledgers.some((ledger) => ledger === null)) {
        lastFailure = "mismatch";
        if (attempt < attempts - 1) await delay(150);
        continue;
      }
      const ledgerSequence = ledgers[0]!;
      if (ledgers.some((ledger) => ledger !== ledgerSequence)) {
        lastFailure = "mismatch";
        if (attempt < attempts - 1) await delay(150);
        continue;
      }

      const quotedUg = toBigIntValue(unwrapResult<unknown>(quoteTx, language));
      const simulatedUgPaid = toBigIntValue(unwrapResult<unknown>(repayTx, language));
      const rawPriceValue = priceTx.result as
        | { price?: unknown; timestamp?: unknown }
        | null
        | undefined;
      const rawDecimalsValue = decimalsTx.result;
      if (!rawPriceValue) {
        throw new RowtopActionError(describeRowtopError(4, language));
      }
      let price: bigint;
      let priceTs: bigint;
      try {
        price = toBigIntValue(rawPriceValue.price);
        priceTs = toBigIntValue(rawPriceValue.timestamp);
      } catch {
        throw new RowtopActionError(describeRowtopError(5, language));
      }
      const decimals = Number(rawDecimalsValue);
      if (price <= 0n) {
        throw new RowtopActionError(describeRowtopError(5, language));
      }
      if (!isValidOracleDecimals(decimals)) {
        throw new RowtopActionError(describeRowtopError(8, language));
      }

      let ledgerTime: bigint | null = null;
      try {
        ledgerTime = await fetchLedgerCloseTime(ledgerSequence);
      } catch {
        ledgerTime = null;
      }
      if (ledgerTime === null) {
        lastFailure = "ledger_time";
        if (attempt < attempts - 1) await delay(150);
        continue;
      }

      const computed = computeRepayPreview({
        amount: input.amount,
        remainingUg: input.remainingUg,
        quotedUg,
        simulatedUgPaid,
        price,
        decimals,
        priceTs,
        ledgerSequence,
        ledgerTime,
        fetchedAtMs: Date.now(),
        toleranceBps: input.toleranceBps,
      });
      if (!computed.ok) {
        throw new RowtopActionError(repayPreviewFailureError(computed.failure, language));
      }
      return computed.preview;
    } catch (error) {
      if (error instanceof RowtopActionError) throw error;
      throw new RowtopActionError(networkError(language));
    }
  }

  if (lastFailure === "ledger_time") {
    throw new RowtopActionError({
      ...networkError(language),
      code: "LEDGER_CLOSE_TIME_UNAVAILABLE",
      message:
        language === "id"
          ? "Waktu tutup ledger untuk quote tidak dapat dibaca dari RPC."
          : "The quote ledger close time could not be read from RPC.",
    });
  }
  throw new RowtopActionError(quoteLedgerMismatchError(language));
}

export type RowtopAction =
  | {
      type: "propose";
      lender: string;
      borrower: string;
      principalUg: bigint;
      dueTs: bigint;
    }
  | { type: "accept"; loanId: bigint }
  | { type: "fund"; loanId: bigint; maxAmount: bigint }
  | { type: "repay"; loanId: bigint; amount: bigint; minUg: bigint }
  | { type: "forgive"; loanId: bigint; ug: bigint }
  | { type: "cancel"; loanId: bigint };

export interface BuiltRowtopAction {
  tx: AssembledTransaction<unknown>;
  proposedLoanId?: bigint;
}

/**
 * Build and simulate a Rowtop mutation. All amounts are integer bigint values
 * (micrograms, USDC units, unix seconds), never formatted display strings.
 */
export async function buildRowtopActionTx(
  action: RowtopAction,
  language: MessageLanguage = "id",
): Promise<BuiltRowtopAction> {
  let client: RowtopSdkClient;
  try {
    client = await getRowtopClient();
  } catch {
    throw new RowtopActionError(networkError(language));
  }

  let tx: AssembledTransaction<unknown>;
  let proposedLoanId: bigint | undefined;
  try {
    switch (action.type) {
      case "propose": {
        const built = await client.propose({
          lender: action.lender,
          borrower: action.borrower,
          principal_ug: action.principalUg,
          due_ts: action.dueTs,
        });
        tx = built as unknown as AssembledTransaction<unknown>;
        const loanId = unwrapResult<unknown>(tx, language);
        proposedLoanId = toBigIntValue(loanId);
        break;
      }
      case "accept": {
        const built = await client.accept({ loan_id: action.loanId });
        tx = built as unknown as AssembledTransaction<unknown>;
        unwrapResult<unknown>(tx, language);
        break;
      }
      case "fund": {
        const built = await client.fund({
          loan_id: action.loanId,
          max_amount: action.maxAmount,
        });
        tx = built as unknown as AssembledTransaction<unknown>;
        unwrapResult<unknown>(tx, language);
        break;
      }
      case "repay": {
        const built = await client.repay({
          loan_id: action.loanId,
          amount: action.amount,
          min_ug: action.minUg,
        });
        tx = built as unknown as AssembledTransaction<unknown>;
        unwrapResult<unknown>(tx, language);
        break;
      }
      case "forgive": {
        const built = await client.forgive({
          loan_id: action.loanId,
          ug: action.ug,
        });
        tx = built as unknown as AssembledTransaction<unknown>;
        unwrapResult<unknown>(tx, language);
        break;
      }
      case "cancel": {
        const built = await client.cancel({ loan_id: action.loanId });
        tx = built as unknown as AssembledTransaction<unknown>;
        unwrapResult<unknown>(tx, language);
        break;
      }
    }
  } catch (error) {
    if (error instanceof RowtopActionError) throw error;
    const message = error instanceof Error ? error.message : "";
    if (/simulation failed/i.test(message)) {
      throw new RowtopActionError(simulationFailedError(language, message));
    }
    throw new RowtopActionError(networkError(language));
  }
  return proposedLoanId !== undefined ? { tx, proposedLoanId } : { tx };
}

export { describeActionFailure };
