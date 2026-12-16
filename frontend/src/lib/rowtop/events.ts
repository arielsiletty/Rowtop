import { StrKey, scValToNative, xdr } from "@stellar/stellar-sdk";
import { LOAN_STATUSES, type LoanStatus } from "./abi";
import { isValidOracleDecimals } from "./grams";

/**
 * Schema v1 Rowtop events. Values are stored as decimal strings so the
 * persisted index stays JSON-safe while preserving exact i128/u64 precision.
 */
export const ROWTOP_EVENT_SCHEMA_VERSION = 1;

export const ROWTOP_EVENT_TYPES = [
  "proposed",
  "accepted",
  "funded",
  "repaid",
  "forgiven",
  "cancelled",
] as const;

export type RowtopEventType = (typeof ROWTOP_EVENT_TYPES)[number];

export type EventHashSource = "rpc-metadata" | "validated-tx-lookup";

export interface StoredLoanEvent {
  schemaVersion: 1;
  id: string;
  contractId: string;
  type: RowtopEventType;
  ledger: number;
  ledgerClosedAt: string;
  ledgerTs: string;
  transactionIndex: number;
  operationIndex: number;
  txHash: string | null;
  hashSource: EventHashSource | null;
  loanId: string;
  lender: string;
  borrower: string;
  status: LoanStatus;
  remainingUg: string;
  amount: string;
  principalUg?: string;
  dueTs?: string;
  ugPaid?: string;
  ugForgiven?: string;
  price?: string;
  priceDecimals?: number;
  priceTs?: string;
}

export function isValidTxHash(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/i.test(value);
}

export function normalizeTxHash(value: unknown): string | null {
  return isValidTxHash(value) ? value.toLowerCase() : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function decodeScVal(value: unknown): unknown {
  if (value instanceof xdr.ScVal) {
    return scValToNative(value);
  }
  return value;
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Event field ${field} must be a non-empty string`);
  }
  return value;
}

function requireStellarAddress(value: unknown, field: string): string {
  const address = requireString(value, field);
  let valid = false;
  try {
    valid = StrKey.isValidEd25519PublicKey(address) || StrKey.isValidContract(address);
  } catch {
    valid = false;
  }
  if (!valid) throw new Error(`Event field ${field} is not a valid Stellar address`);
  return address;
}

function toBigInt(value: unknown, field: string): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isInteger(value)) return BigInt(value);
  if (typeof value === "string" && /^-?\d+$/.test(value)) return BigInt(value);
  throw new Error(`Event field ${field} must be an integer`);
}

function requireNonNegative(value: unknown, field: string): bigint {
  const parsed = toBigInt(value, field);
  if (parsed < 0n) throw new Error(`Event field ${field} cannot be negative`);
  return parsed;
}

function requirePositive(value: unknown, field: string): bigint {
  const parsed = toBigInt(value, field);
  if (parsed <= 0n) throw new Error(`Event field ${field} must be positive`);
  return parsed;
}

function requireNonNegativeInteger(value: unknown, field: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`Event field ${field} must be a non-negative integer`);
  }
  return parsed;
}

function normalizeStatus(value: unknown): LoanStatus {
  let raw: unknown = value;
  if (Array.isArray(raw)) raw = raw[0];
  if (isRecord(raw) && "tag" in raw) raw = raw.tag;
  if (typeof raw !== "string" || !LOAN_STATUSES.includes(raw as LoanStatus)) {
    throw new Error(`Unknown loan status in event: ${String(raw)}`);
  }
  return raw as LoanStatus;
}

function isKnownEventType(value: string): value is RowtopEventType {
  return (ROWTOP_EVENT_TYPES as readonly string[]).includes(value);
}

export interface RawRowtopEventInput {
  id: string;
  ledger: number;
  ledgerClosedAt: string;
  transactionIndex: number;
  operationIndex: number;
  inSuccessfulContractCall?: boolean;
  txHash?: string | null;
  contractId?: unknown;
  topic: readonly unknown[];
  value: unknown;
}

/**
 * Decode one Soroban contract event using the deployed Rowtop ABI schema v1.
 * Throws on malformed events so the indexer can report them honestly instead
 * of persisting guessed values.
 */
export function normalizeRowtopEvent(
  input: RawRowtopEventInput,
  expectedContractId?: string,
): StoredLoanEvent {
  if (input.inSuccessfulContractCall === false) {
    throw new Error("Contract event was not emitted by a successful call");
  }
  const rawContractId = input.contractId;
  if (rawContractId !== undefined && rawContractId !== null && typeof rawContractId !== "string") {
    throw new Error("Contract event has an invalid contract ID");
  }
  if (expectedContractId && rawContractId && rawContractId !== expectedContractId) {
    throw new Error("Contract event belongs to a different contract");
  }
  if (!expectedContractId && !rawContractId) {
    throw new Error("Contract event is missing its contract ID");
  }
  if (!Number.isSafeInteger(input.ledger) || input.ledger <= 0) {
    throw new Error("Event ledger must be a positive integer");
  }
  if (typeof input.id !== "string" || input.id.length === 0) {
    throw new Error("Event ID is missing");
  }
  const ledgerClosedAt = requireString(input.ledgerClosedAt, "ledgerClosedAt");
  const transactionIndex = requireNonNegativeInteger(
    input.transactionIndex,
    "transactionIndex",
  );
  const operationIndex = requireNonNegativeInteger(input.operationIndex, "operationIndex");

  if (!Array.isArray(input.topic) || input.topic.length < 2) {
    throw new Error("Rowtop event must have [event_name, loan_id] topics");
  }
  const topics = input.topic.map((topic) => decodeScVal(topic));
  const eventNameValue = topics[0];
  const eventName = typeof eventNameValue === "string" ? eventNameValue : null;
  if (!eventName || !isKnownEventType(eventName)) {
    throw new Error(`Unknown Rowtop event name: ${String(eventNameValue)}`);
  }
  const loanId = requirePositive(topics[1], "loan_id");

  const nativeValue = decodeScVal(input.value);
  if (!isRecord(nativeValue)) {
    throw new Error("Rowtop event value must be a map");
  }

  const base: StoredLoanEvent = {
    schemaVersion: ROWTOP_EVENT_SCHEMA_VERSION,
    id: input.id,
    contractId: expectedContractId ?? (rawContractId as string),
    type: eventName,
    ledger: input.ledger,
    ledgerClosedAt,
    ledgerTs: requireNonNegative(nativeValue.ledger_ts, "ledger_ts").toString(),
    transactionIndex,
    operationIndex,
    txHash: normalizeTxHash(input.txHash),
    hashSource: normalizeTxHash(input.txHash) ? "rpc-metadata" : null,
    loanId: loanId.toString(),
    lender: requireStellarAddress(nativeValue.lender, "lender"),
    borrower: requireStellarAddress(nativeValue.borrower, "borrower"),
    status: normalizeStatus(nativeValue.status),
    remainingUg: requireNonNegative(nativeValue.remaining_ug, "remaining_ug").toString(),
    amount: requireNonNegative(nativeValue.amount, "amount").toString(),
  };

  switch (eventName) {
    case "proposed":
      base.principalUg = requireNonNegative(nativeValue.principal_ug, "principal_ug").toString();
      base.dueTs = requireNonNegative(nativeValue.due_ts, "due_ts").toString();
      break;
    case "accepted":
      break;
    case "funded":
      base.principalUg = requireNonNegative(nativeValue.principal_ug, "principal_ug").toString();
      base.price = requirePositive(nativeValue.price, "price").toString();
      base.priceDecimals = requireNonNegativeInteger(nativeValue.price_decimals, "price_decimals");
      if (!isValidOracleDecimals(base.priceDecimals)) {
        throw new Error("Event price_decimals is outside the supported range");
      }
      base.priceTs = requireNonNegative(nativeValue.price_ts, "price_ts").toString();
      break;
    case "repaid":
      base.ugPaid = requirePositive(nativeValue.ug_paid, "ug_paid").toString();
      base.price = requirePositive(nativeValue.price, "price").toString();
      base.priceDecimals = requireNonNegativeInteger(nativeValue.price_decimals, "price_decimals");
      if (!isValidOracleDecimals(base.priceDecimals)) {
        throw new Error("Event price_decimals is outside the supported range");
      }
      base.priceTs = requireNonNegative(nativeValue.price_ts, "price_ts").toString();
      break;
    case "forgiven":
      base.ugForgiven = requirePositive(nativeValue.ug_forgiven, "ug_forgiven").toString();
      break;
    case "cancelled":
      base.principalUg = requireNonNegative(nativeValue.principal_ug, "principal_ug").toString();
      break;
  }

  return base;
}

/** Stable chronological order: ledger, transaction order, operation order, event ID. */
export function compareLoanEvents(a: StoredLoanEvent, b: StoredLoanEvent): number {
  if (a.ledger !== b.ledger) return a.ledger - b.ledger;
  if (a.transactionIndex !== b.transactionIndex) {
    return a.transactionIndex - b.transactionIndex;
  }
  if (a.operationIndex !== b.operationIndex) {
    return a.operationIndex - b.operationIndex;
  }
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

export function eventsForLoan(events: readonly StoredLoanEvent[], loanId: string): StoredLoanEvent[] {
  return events.filter((event) => event.loanId === loanId).sort(compareLoanEvents);
}

export function eventsForWallet(
  events: readonly StoredLoanEvent[],
  address: string,
): StoredLoanEvent[] {
  return events
    .filter((event) => event.lender === address || event.borrower === address)
    .sort(compareLoanEvents);
}

export function loanIdsForWallet(events: readonly StoredLoanEvent[], address: string): bigint[] {
  const ids = new Map<string, bigint>();
  for (const event of eventsForWallet(events, address)) {
    if (!ids.has(event.loanId)) ids.set(event.loanId, BigInt(event.loanId));
  }
  return [...ids.values()].sort((a, b) => (a > b ? -1 : a < b ? 1 : 0));
}

/**
 * Semantic event identity used to match an event lacking a hash against a
 * successful ledger transaction's contract events during validated lookup.
 */
export function rowtopEventIdentity(event: StoredLoanEvent): string {
  return JSON.stringify({
    type: event.type,
    loanId: event.loanId,
    ledger: event.ledger,
    ledgerTs: event.ledgerTs,
    lender: event.lender,
    borrower: event.borrower,
    status: event.status,
    remainingUg: event.remainingUg,
    amount: event.amount,
    principalUg: event.principalUg ?? null,
    dueTs: event.dueTs ?? null,
    ugPaid: event.ugPaid ?? null,
    ugForgiven: event.ugForgiven ?? null,
    price: event.price ?? null,
    priceDecimals: event.priceDecimals ?? null,
    priceTs: event.priceTs ?? null,
  });
}

export function eventHasPrice(event: StoredLoanEvent): boolean {
  return event.type === "funded" || event.type === "repaid";
}
