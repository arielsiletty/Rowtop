import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { StrKey, xdr } from "@stellar/stellar-sdk";
import { Server } from "@stellar/stellar-sdk/rpc";
import { getPublicConfig, type EnvLike, type PublicConfig } from "../config";
import {
  compareLoanEvents,
  eventsForLoan,
  eventsForWallet,
  isValidTxHash,
  normalizeRowtopEvent,
  normalizeTxHash,
  ROWTOP_EVENT_SCHEMA_VERSION,
  rowtopEventIdentity,
  type StoredLoanEvent,
} from "./events";

export const INDEX_ARCHIVE_SOURCE =
  "Soroban RPC getEvents retention window. Events older than oldestLedger must be sourced from Stellar Expert testnet transaction history or an exported event archive; this MVP does not import archives automatically.";
export const INDEX_STORE_VERSION = 1;
const DEFAULT_STORAGE_PATH = ".data/loan-index.json";
const DEFAULT_SYNC_INTERVAL_MS = 60_000;
const DEFAULT_MIN_SYNC_INTERVAL_MS = 15_000;
export const INDEX_STALE_AFTER_MS = 5 * 60_000;
const DEFAULT_PAGE_LIMIT = 100;
const MAX_EVENT_PAGES = 200;

export interface Lock {
  fromLedger: number;
  toLedger: number;
  reason: "retention";
  archiveSource: string;
}

export interface IndexCheckpoint {
  lastScannedLedger: number | null;
  coverageStartLedger: number | null;
  lastSyncedAt: string | null;
  latestLedger: number | null;
  oldestLedger: number | null;
  retentionWindow: number | null;
  gaps: Lock[];
  skippedInvalidEvents: number;
}

export interface PersistedLoanIndex {
  version: typeof INDEX_STORE_VERSION;
  contractId: string;
  deploymentLedger: number;
  schemaVersion: typeof ROWTOP_EVENT_SCHEMA_VERSION;
  events: StoredLoanEvent[];
  checkpoint: IndexCheckpoint;
}

export interface IndexerRpcHealth {
  latestLedger: number;
  oldestLedger: number;
  ledgerRetentionWindow?: number;
}

export interface IndexerRpcEvent {
  id: string;
  type: string;
  ledger: number;
  ledgerClosedAt: string;
  transactionIndex: number;
  operationIndex: number;
  inSuccessfulContractCall?: boolean;
  txHash?: string;
  contractId?: unknown;
  topic: readonly unknown[];
  value: unknown;
}

export interface IndexerEventsRequest {
  contractId: string;
  startLedger?: number;
  cursor?: string;
  limit: number;
}

export interface IndexerEventsResponse {
  events: IndexerRpcEvent[];
  cursor: string;
  latestLedger: number;
  oldestLedger: number;
}

export interface IndexerTransactionInfo {
  status: string;
  ledger: number;
  txHash: string;
  events?: {
    contractEventsXdr?: xdr.ContractEvent[][];
  };
}

export interface IndexerTransactionsRequest {
  startLedger?: number;
  cursor?: string;
  limit: number;
}

export interface IndexerTransactionsResponse {
  transactions: IndexerTransactionInfo[];
  cursor?: string;
}

export interface IndexerRpc {
  getHealth(): Promise<IndexerRpcHealth>;
  getEvents(request: IndexerEventsRequest): Promise<IndexerEventsResponse>;
  getTransactions?(
    request: IndexerTransactionsRequest,
  ): Promise<IndexerTransactionsResponse>;
}

export interface LoanIndexConfig {
  config: PublicConfig;
  storagePath: string;
}

export interface ResolvedSyncDeps extends LoanIndexConfig {
  rpc?: IndexerRpc;
  now?: () => number;
  pageLimit?: number;
}

export interface SyncInfo {
  stale: boolean;
  syncing: boolean;
  error: string | null;
  lagLedgers: number | null;
  hashMissingCount: number;
  archiveSource: string;
}

export interface LoanIndexApiData {
  ok: true;
  source: "persistent-event-index";
  contractId: string;
  deploymentLedger: number;
  schemaVersion: 1;
  events: StoredLoanEvent[];
  checkpoint: IndexCheckpoint;
  sync: SyncInfo;
}

export class IndexUnavailableError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "IndexUnavailableError";
    this.code = code;
  }
}

export function getLoanIndexConfig(env: EnvLike = process.env as EnvLike): LoanIndexConfig {
  const config = getPublicConfig(env);
  const rawPath = env.ROWTOP_INDEX_PATH?.trim() || DEFAULT_STORAGE_PATH;
  const storagePath = path.isAbsolute(rawPath)
    ? rawPath
    : path.resolve(/* turbopackIgnore: true */ process.cwd(), rawPath);
  return { config, storagePath };
}

function emptyIndex(config: PublicConfig): PersistedLoanIndex {
  return {
    version: INDEX_STORE_VERSION,
    contractId: config.rowtopContractId,
    deploymentLedger: config.deploymentLedger,
    schemaVersion: ROWTOP_EVENT_SCHEMA_VERSION,
    events: [],
    checkpoint: {
      lastScannedLedger: null,
      coverageStartLedger: null,
      lastSyncedAt: null,
      latestLedger: null,
      oldestLedger: null,
      retentionWindow: null,
      gaps: [],
      skippedInvalidEvents: 0,
    },
  };
}

function isPersistedStore(value: unknown): value is PersistedLoanIndex {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  if (record.version !== INDEX_STORE_VERSION) return false;
  if (record.schemaVersion !== ROWTOP_EVENT_SCHEMA_VERSION) return false;
  if (typeof record.contractId !== "string") return false;
  if (!Array.isArray(record.events)) return false;
  if (!record.checkpoint || typeof record.checkpoint !== "object") return false;
  const checkpoint = record.checkpoint as Record<string, unknown>;
  return (
    Array.isArray(checkpoint.gaps) &&
    (checkpoint.lastScannedLedger === null || typeof checkpoint.lastScannedLedger === "number") &&
    (checkpoint.lastSyncedAt === null || typeof checkpoint.lastSyncedAt === "string")
  );
}

export async function readIndexStore(
  storagePath: string,
  config: PublicConfig,
): Promise<PersistedLoanIndex> {
  let raw: string;
  try {
    raw = await readFile(storagePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return emptyIndex(config);
    }
    throw new IndexUnavailableError(
      "INDEX_STORE_READ_FAILED",
      "Index storage could not be read.",
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new IndexUnavailableError(
      "INDEX_STORE_INVALID",
      "Index storage is not valid JSON.",
    );
  }
  if (!isPersistedStore(parsed)) {
    throw new IndexUnavailableError(
      "INDEX_STORE_INVALID",
      "Index storage does not match schema v1.",
    );
  }
  if (parsed.contractId !== config.rowtopContractId) {
    // A different deployed contract must never be mixed into this history.
    return emptyIndex(config);
  }
  return {
    ...parsed,
    deploymentLedger: config.deploymentLedger,
    events: [...parsed.events].sort(compareLoanEvents),
  };
}

export async function writeIndexStore(
  storagePath: string,
  store: PersistedLoanIndex,
): Promise<void> {
  const directory = path.dirname(storagePath);
  await mkdir(directory, { recursive: true });
  const tempPath = `${storagePath}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    await writeFile(tempPath, `${JSON.stringify(store, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
    await rename(tempPath, storagePath);
  } catch (error) {
    try {
      await unlink(tempPath);
    } catch {
      // Ignore cleanup errors; the original checkpoint file remains intact.
    }
    if (error instanceof IndexUnavailableError) throw error;
    throw new IndexUnavailableError(
      "INDEX_STORE_WRITE_FAILED",
      "Index storage could not be written.",
    );
  }
}

function extractContractId(event: IndexerRpcEvent): string | undefined {
  const raw = event.contractId;
  if (typeof raw === "string") return raw;
  if (raw && typeof raw === "object") {
    const candidate = raw as {
      contractId?: () => unknown;
      toString?: () => string;
    };
    if (typeof candidate.contractId === "function") {
      try {
        const value = candidate.contractId();
        if (typeof value === "string") return value;
      } catch {
        // Fall through to toString.
      }
    }
    if (typeof candidate.toString === "function") {
      const value = candidate.toString();
      if (/^C[A-Z2-7]{55}$/.test(value)) return value;
    }
  }
  return undefined;
}

function mergeGap(gaps: Lock[], fromLedger: number, toLedger: number): Lock[] {
  if (toLedger < fromLedger) return gaps;
  const next = [
    ...gaps,
    {
      fromLedger,
      toLedger,
      reason: "retention" as const,
      archiveSource: INDEX_ARCHIVE_SOURCE,
    },
  ].sort((a, b) => a.fromLedger - b.fromLedger);
  const merged: Lock[] = [];
  for (const gap of next) {
    const last = merged[merged.length - 1];
    if (last && gap.fromLedger <= last.toLedger + 1) {
      last.toLedger = Math.max(last.toLedger, gap.toLedger);
    } else {
      merged.push({ ...gap });
    }
  }
  return merged;
}

function decodeCandidateEvents(
  contractId: string,
  transaction: IndexerTransactionInfo,
  target: StoredLoanEvent,
): StoredLoanEvent[] {
  const decoded: StoredLoanEvent[] = [];
  const groups = transaction.events?.contractEventsXdr ?? [];
  for (const group of groups) {
    for (const contractEvent of group) {
      try {
        const rawContract = contractEvent.contractId();
        if (!rawContract) continue;
        const eventContract = StrKey.encodeContract(
          Buffer.from(rawContract as unknown as Uint8Array),
        );
        if (eventContract !== contractId) continue;
        const body = contractEvent.body().v0();
        const normalized = normalizeRowtopEvent(
          {
            id: "validated-lookup",
            ledger: transaction.ledger,
            ledgerClosedAt: target.ledgerClosedAt,
            transactionIndex: 0,
            operationIndex: 0,
            txHash: transaction.txHash,
            contractId: eventContract,
            topic: body.topics(),
            value: body.data(),
          },
          contractId,
        );
        decoded.push(normalized);
      } catch {
        // Ignore unrelated/non-Rowtop contract events in the transaction.
      }
    }
  }
  return decoded;
}

async function lookupTxHashForEvent(
  rpc: IndexerRpc,
  contractId: string,
  event: StoredLoanEvent,
): Promise<string | null> {
  if (!rpc.getTransactions) return null;
  const limit = 100;
  const targetIdentity = rowtopEventIdentity(event);
  let cursor: string | undefined;
  for (let page = 0; page < 20; page += 1) {
    let response: IndexerTransactionsResponse;
    try {
      response = cursor
        ? await rpc.getTransactions({ cursor, limit })
        : await rpc.getTransactions({ startLedger: event.ledger, limit });
    } catch {
      return null;
    }
    for (const transaction of response.transactions) {
      if (transaction.ledger > event.ledger) return null;
      if (transaction.ledger !== event.ledger) continue;
      if (transaction.status !== "SUCCESS") continue;
      if (!isValidTxHash(transaction.txHash)) continue;
      const candidates = decodeCandidateEvents(contractId, transaction, event);
      for (const candidate of candidates) {
        if (rowtopEventIdentity(candidate) === targetIdentity) {
          return normalizeTxHash(transaction.txHash);
        }
      }
    }
    if (response.transactions.length < limit) break;
    const nextCursor = response.cursor;
    if (!nextCursor || nextCursor === cursor) break;
    cursor = nextCursor;
  }
  return null;
}

function addOrMergeEvent(
  events: Map<string, StoredLoanEvent>,
  event: StoredLoanEvent,
): void {
  const existing = events.get(event.id);
  if (!existing) {
    events.set(event.id, event);
    return;
  }
  if (!existing.txHash && event.txHash) {
    events.set(event.id, {
      ...existing,
      txHash: event.txHash,
      hashSource: event.hashSource,
    });
  }
}

export interface PerformSyncDeps extends LoanIndexConfig {
  rpc: IndexerRpc;
  now: () => number;
  pageLimit: number;
}

async function performIndexSync(deps: PerformSyncDeps): Promise<PersistedLoanIndex> {
  const { config, storagePath, rpc, now, pageLimit } = deps;
  const existing = await readIndexStore(storagePath, config);
  const health = await rpc.getHealth();
  if (
    !Number.isSafeInteger(health.latestLedger) ||
    !Number.isSafeInteger(health.oldestLedger) ||
    health.latestLedger <= 0 ||
    health.oldestLedger <= 0
  ) {
    throw new Error("RPC health response is invalid");
  }
  const latestLedger = health.latestLedger;
  const oldestLedger = health.oldestLedger;
  const retentionWindow =
    typeof health.ledgerRetentionWindow === "number"
      ? health.ledgerRetentionWindow
      : existing.checkpoint.retentionWindow;

  const events = new Map<string, StoredLoanEvent>();
  for (const event of existing.events) events.set(event.id, event);
  let gaps = [...existing.checkpoint.gaps];
  let skippedInvalidEvents = existing.checkpoint.skippedInvalidEvents;
  let coverageStartLedger = existing.checkpoint.coverageStartLedger;
  let lastScannedLedger = existing.checkpoint.lastScannedLedger;
  let scanStart: number;

  if (lastScannedLedger === null) {
    const neededStart = config.deploymentLedger;
    if (oldestLedger > neededStart) {
      gaps = mergeGap(gaps, neededStart, oldestLedger - 1);
      coverageStartLedger = oldestLedger;
    } else {
      coverageStartLedger = neededStart;
    }
    scanStart = Math.max(neededStart, oldestLedger);
  } else {
    const nextNeeded = Math.max(config.deploymentLedger, lastScannedLedger + 1);
    if (oldestLedger > nextNeeded) {
      gaps = mergeGap(gaps, nextNeeded, oldestLedger - 1);
    }
    scanStart = Math.max(nextNeeded, oldestLedger);
  }

  let responseLatestLedger = latestLedger;
  let lastProcessedLedger: number | null = null;
  let paginationIncomplete = false;
  if (scanStart <= latestLedger) {
    let cursor: string | undefined;
    let pages = 0;
    let scanFinished = false;
    while (!scanFinished) {
      if (pages >= MAX_EVENT_PAGES) {
        // A partial scan must not advance the checkpoint past events that
        // were not yet read; resume from the last processed ledger next time
        // (event-ID dedupe makes re-reading that ledger safe).
        paginationIncomplete = true;
        break;
      }
      const response = cursor
        ? await rpc.getEvents({
            contractId: config.rowtopContractId,
            cursor,
            limit: pageLimit,
          })
        : await rpc.getEvents({
            contractId: config.rowtopContractId,
            startLedger: scanStart,
            limit: pageLimit,
          });
      responseLatestLedger =
        response.latestLedger > 0
          ? Math.max(responseLatestLedger, response.latestLedger)
          : responseLatestLedger;
      for (const raw of response.events) {
        if (Number.isSafeInteger(raw.ledger) && raw.ledger > 0) {
          lastProcessedLedger = Math.max(lastProcessedLedger ?? 0, raw.ledger);
        }
        if (raw.type !== "contract") continue;
        if (raw.inSuccessfulContractCall === false) continue;
        const contractId = extractContractId(raw);
        if (contractId && contractId !== config.rowtopContractId) continue;
        try {
          const normalized = normalizeRowtopEvent(
            {
              id: raw.id,
              ledger: raw.ledger,
              ledgerClosedAt: raw.ledgerClosedAt,
              transactionIndex: raw.transactionIndex,
              operationIndex: raw.operationIndex,
              ...(raw.inSuccessfulContractCall !== undefined
                ? { inSuccessfulContractCall: raw.inSuccessfulContractCall }
                : {}),
              txHash: raw.txHash ?? null,
              contractId: contractId ?? config.rowtopContractId,
              topic: raw.topic,
              value: raw.value,
            },
            config.rowtopContractId,
          );
          addOrMergeEvent(events, normalized);
        } catch {
          skippedInvalidEvents += 1;
        }
      }
      pages += 1;
      if (response.events.length < pageLimit) {
        scanFinished = true;
        break;
      }
      const nextCursor = response.cursor;
      if (!nextCursor || nextCursor === cursor) {
        // A full page without forward progress cannot prove the scan reached
        // the latest ledger; resume from the safe high-water next time.
        paginationIncomplete = true;
        break;
      }
      cursor = nextCursor;
    }
  }

  for (const [id, event] of events) {
    if (event.txHash) continue;
    const lookedUp = await lookupTxHashForEvent(rpc, config.rowtopContractId, event);
    if (lookedUp) {
      events.set(id, {
        ...event,
        txHash: lookedUp,
        hashSource: "validated-tx-lookup",
      });
    }
  }

  const sortedEvents = [...events.values()].sort(compareLoanEvents);
  let nextLastScannedLedger = Math.max(
    lastScannedLedger ?? 0,
    responseLatestLedger,
    latestLedger,
  );
  if (paginationIncomplete) {
    // Re-read the ledger of the last event seen (inclusive) next time.
    const safeHighWater =
      lastProcessedLedger !== null
        ? Math.max(lastScannedLedger ?? 0, lastProcessedLedger - 1)
        : (lastScannedLedger ?? Math.max(0, scanStart - 1));
    nextLastScannedLedger = safeHighWater;
  }
  const store: PersistedLoanIndex = {
    version: INDEX_STORE_VERSION,
    contractId: config.rowtopContractId,
    deploymentLedger: config.deploymentLedger,
    schemaVersion: ROWTOP_EVENT_SCHEMA_VERSION,
    events: sortedEvents,
    checkpoint: {
      lastScannedLedger: nextLastScannedLedger > 0 ? nextLastScannedLedger : lastScannedLedger,
      coverageStartLedger,
      lastSyncedAt: new Date(now()).toISOString(),
      latestLedger,
      oldestLedger,
      retentionWindow: retentionWindow ?? null,
      gaps,
      skippedInvalidEvents,
    },
  };
  await writeIndexStore(storagePath, store);
  return store;
}

const activeSyncs = new Map<string, Promise<PersistedLoanIndex>>();

export async function syncLoanIndex(
  deps: Partial<ResolvedSyncDeps> = {},
): Promise<PersistedLoanIndex> {
  const resolved = deps.config && deps.storagePath
    ? { config: deps.config, storagePath: deps.storagePath }
    : getLoanIndexConfig();
  const rpc = deps.rpc ?? createSdkRpc(new Server(resolved.config.rpcUrl));
  const performDeps: PerformSyncDeps = {
    config: resolved.config,
    storagePath: resolved.storagePath,
    rpc,
    now: deps.now ?? Date.now,
    pageLimit: deps.pageLimit ?? DEFAULT_PAGE_LIMIT,
  };

  const previous = activeSyncs.get(resolved.storagePath);
  const next = (previous ? previous.catch(() => undefined) : Promise.resolve())
    .then(() => performIndexSync(performDeps));
  activeSyncs.set(resolved.storagePath, next);
  try {
    return await next;
  } finally {
    if (activeSyncs.get(resolved.storagePath) === next) {
      activeSyncs.delete(resolved.storagePath);
    }
  }
}

const lastAttemptAt = new Map<string, number>();
const lastErrorByPath = new Map<string, string>();

export interface EnsureFreshOptions extends Partial<ResolvedSyncDeps> {
  force?: boolean;
  minSyncIntervalMs?: number;
}

export async function ensureFreshIndex(
  options: EnsureFreshOptions = {},
): Promise<PersistedLoanIndex> {
  const resolved =
    options.config && options.storagePath
      ? { config: options.config, storagePath: options.storagePath }
      : getLoanIndexConfig();
  const now = options.now ?? Date.now;
  const nowMs = now();
  const interval = options.minSyncIntervalMs ?? DEFAULT_MIN_SYNC_INTERVAL_MS;
  const lastAttempt = lastAttemptAt.get(resolved.storagePath);
  const shouldSync =
    options.force === true ||
    lastAttempt === undefined ||
    nowMs - lastAttempt >= interval;

  let store: PersistedLoanIndex | null = null;
  let readError: unknown = null;
  try {
    store = await readIndexStore(resolved.storagePath, resolved.config);
  } catch (error) {
    readError = error;
  }
  if (readError) {
    throw readError;
  }
  if (!shouldSync && store) {
    return store;
  }

  lastAttemptAt.set(resolved.storagePath, nowMs);
  try {
    const synced = await syncLoanIndex({
      ...options,
      config: resolved.config,
      storagePath: resolved.storagePath,
      now,
    });
    lastErrorByPath.delete(resolved.storagePath);
    return synced;
  } catch (error) {
    const code =
      error instanceof IndexUnavailableError ? error.code : "RPC_UNAVAILABLE";
    lastErrorByPath.set(resolved.storagePath, code);
    if (store) return store;
    throw new IndexUnavailableError(code, "Index sync failed and no stored copy is available.");
  }
}

function lastSyncErrorForPath(storagePath: string): string | null {
  return lastErrorByPath.get(storagePath) ?? null;
}

export interface GetLoanIndexDataOptions extends EnsureFreshOptions {
  address?: string;
  loanId?: string;
}

export async function getLoanIndexData(
  options: GetLoanIndexDataOptions = {},
): Promise<LoanIndexApiData> {
  const resolved =
    options.config && options.storagePath
      ? { config: options.config, storagePath: options.storagePath }
      : getLoanIndexConfig();
  const store = await ensureFreshIndex({
    ...options,
    config: resolved.config,
    storagePath: resolved.storagePath,
  });
  const syncError = lastSyncErrorForPath(resolved.storagePath);
  let events = store.events;
  if (options.loanId) events = eventsForLoan(events, options.loanId);
  if (options.address) events = eventsForWallet(events, options.address);
  const hashMissingCount = store.events.filter((event) => !event.txHash).length;
  const lagLedgers =
    store.checkpoint.latestLedger !== null && store.checkpoint.lastScannedLedger !== null
      ? Math.max(0, store.checkpoint.latestLedger - store.checkpoint.lastScannedLedger)
      : null;
  const nowMs = (options.now ?? Date.now)();
  const lastSyncedMs =
    store.checkpoint.lastSyncedAt !== null
      ? Date.parse(store.checkpoint.lastSyncedAt)
      : Number.NaN;
  const syncedRecently =
    Number.isFinite(lastSyncedMs) && nowMs - lastSyncedMs <= INDEX_STALE_AFTER_MS;
  const stale =
    syncError !== null ||
    store.checkpoint.lastSyncedAt === null ||
    !syncedRecently ||
    (lagLedgers !== null && lagLedgers > 0);
  return {
    ok: true,
    source: "persistent-event-index",
    contractId: store.contractId,
    deploymentLedger: store.deploymentLedger,
    schemaVersion: ROWTOP_EVENT_SCHEMA_VERSION,
    events,
    checkpoint: store.checkpoint,
    sync: {
      stale,
      syncing: activeSyncs.has(resolved.storagePath),
      error: syncError,
      lagLedgers,
      hashMissingCount,
      archiveSource: INDEX_ARCHIVE_SOURCE,
    },
  };
}

function isValidAddress(value: string): boolean {
  try {
    return StrKey.isValidEd25519PublicKey(value) || StrKey.isValidContract(value);
  } catch {
    return false;
  }
}

export function isValidIndexAddress(value: string): boolean {
  return isValidAddress(value);
}

export function createSdkRpc(server: Server): IndexerRpc {
  return {
    async getHealth() {
      const health = await server.getHealth();
      return {
        latestLedger: health.latestLedger,
        oldestLedger: health.oldestLedger,
        ledgerRetentionWindow: health.ledgerRetentionWindow,
      };
    },
    async getEvents(request) {
      const filters = [
        { type: "contract" as const, contractIds: [request.contractId] },
      ];
      const response = request.cursor
        ? await server.getEvents({
            cursor: request.cursor,
            filters,
            limit: request.limit,
          })
        : await server.getEvents({
            startLedger: request.startLedger ?? 0,
            filters,
            limit: request.limit,
          });
      return {
        events: response.events.map((event) => ({
          id: event.id,
          type: event.type,
          ledger: event.ledger,
          ledgerClosedAt: event.ledgerClosedAt,
          transactionIndex: event.transactionIndex,
          operationIndex: event.operationIndex,
          inSuccessfulContractCall: event.inSuccessfulContractCall,
          txHash: event.txHash,
          contractId: event.contractId,
          topic: event.topic,
          value: event.value,
        })),
        cursor: response.cursor,
        latestLedger: response.latestLedger,
        oldestLedger: response.oldestLedger,
      };
    },
    async getTransactions(request) {
      const response = request.cursor
        ? await server.getTransactions({
            pagination: { cursor: request.cursor, limit: request.limit },
          })
        : await server.getTransactions({
            startLedger: request.startLedger ?? 0,
            pagination: { limit: request.limit },
          });
      return {
        transactions: response.transactions.map((transaction) => ({
          status: transaction.status,
          ledger: transaction.ledger,
          txHash: transaction.txHash,
          events: {
            contractEventsXdr: transaction.events?.contractEventsXdr,
          },
        })),
        cursor: response.cursor,
      };
    },
  };
}

export function startLoanIndexScheduler(): void {
  if (process.env.ROWTOP_DISABLE_INDEXER === "1") return;
  const holder = globalThis as { __rowtopIndexSchedulerStarted?: boolean };
  if (holder.__rowtopIndexSchedulerStarted) return;
  holder.__rowtopIndexSchedulerStarted = true;

  const intervalRaw = process.env.ROWTOP_INDEX_SYNC_INTERVAL_MS?.trim();
  const parsed = intervalRaw ? Number(intervalRaw) : DEFAULT_SYNC_INTERVAL_MS;
  const intervalMs =
    Number.isFinite(parsed) && parsed >= 5_000 && parsed <= 3_600_000
      ? parsed
      : DEFAULT_SYNC_INTERVAL_MS;

  const run = () => {
    void ensureFreshIndex({ force: true }).catch(() => {
      // ensureFreshIndex already records a sanitized error code for API responses.
    });
  };
  run();
  const timer = setInterval(run, intervalMs);
  timer.unref?.();
}
