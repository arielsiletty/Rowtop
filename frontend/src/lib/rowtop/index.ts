import type { MessageLanguage } from "../passkey/errors";
import { fetchLoan } from "./client";
import type { Loan } from "./abi";
import type { StoredLoanEvent } from "./events";
import { parseLoanId } from "./grams";

/**
 * Read interface for the home loan lists. The persistent server-side event
 * index (served by `/api/index`) supplies candidate loan IDs by wallet role;
 * every displayed loan is then refreshed with `get_loan` so balances and
 * status always come from the contract. Loan detail never depends on the
 * index: it always reads `get_loan(loanId)` directly.
 */
export type LoanIndexStatus = "ready" | "syncing" | "unavailable";

export interface LoanIndexGap {
  fromLedger: number;
  toLedger: number;
  reason: "retention";
  archiveSource: string;
}

export interface LoanIndexCheckpoint {
  lastScannedLedger: number | null;
  coverageStartLedger: number | null;
  lastSyncedAt: string | null;
  latestLedger: number | null;
  oldestLedger: number | null;
  retentionWindow: number | null;
  gaps: LoanIndexGap[];
  skippedInvalidEvents: number;
}

export interface LoanIndexSyncInfo {
  stale: boolean;
  syncing: boolean;
  error: string | null;
  lagLedgers: number | null;
  hashMissingCount: number;
  archiveSource: string;
}

export interface LoanIndexApiResponse {
  ok: true;
  source: "persistent-event-index";
  contractId: string;
  deploymentLedger: number;
  schemaVersion: 1;
  events: StoredLoanEvent[];
  checkpoint: LoanIndexCheckpoint;
  sync: LoanIndexSyncInfo;
}

export interface LoanIndexSnapshot {
  status: LoanIndexStatus;
  source: string;
  entries: Loan[];
  warnings: string[];
  syncedAt: string | null;
  lagLedgers: number | null;
  coverageStartLedger: number | null;
}

export interface LoanIndexListOptions {
  refresh?: boolean;
}

export interface LoanIndexReader {
  readonly source: string;
  listLoans(
    address: string,
    language: MessageLanguage,
    options?: LoanIndexListOptions,
  ): Promise<LoanIndexSnapshot>;
}

export class LoanIndexClientError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "LoanIndexClientError";
    this.code = code;
  }
}

const LOCAL_LOAN_IDS_KEY = "rowtop.loans.ids.v1";
const MAX_LOCAL_LOAN_IDS = 100;

function browserStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Remember a public loan ID opened or created in this browser. */
export function rememberLoanId(loanId: bigint): void {
  const normalized = loanId.toString();
  if (!parseLoanId(normalized)) return;
  const storage = browserStorage();
  if (!storage) return;
  try {
    const existing = loadRememberedLoanIds().map((id) => id.toString());
    const next = [normalized, ...existing.filter((id) => id !== normalized)].slice(
      0,
      MAX_LOCAL_LOAN_IDS,
    );
    storage.setItem(LOCAL_LOAN_IDS_KEY, JSON.stringify(next));
  } catch {
    // Best-effort local registry only; direct loan links still work without it.
  }
}

export function loadRememberedLoanIds(): bigint[] {
  const storage = browserStorage();
  if (!storage) return [];
  try {
    const data: unknown = JSON.parse(storage.getItem(LOCAL_LOAN_IDS_KEY) ?? "null");
    if (!Array.isArray(data)) return [];
    const seen = new Set<string>();
    const ids: bigint[] = [];
    for (const item of data) {
      if (typeof item !== "string") continue;
      const parsed = parseLoanId(item);
      if (!parsed) continue;
      const key = parsed.toString();
      if (seen.has(key)) continue;
      seen.add(key);
      ids.push(parsed);
    }
    return ids;
  } catch {
    return [];
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCheckpoint(value: unknown): value is LoanIndexCheckpoint {
  if (!isRecord(value)) return false;
  return (
    Array.isArray(value.gaps) &&
    (value.lastScannedLedger === null || typeof value.lastScannedLedger === "number") &&
    (value.lastSyncedAt === null || typeof value.lastSyncedAt === "string") &&
    typeof value.skippedInvalidEvents === "number"
  );
}

function isSyncInfo(value: unknown): value is LoanIndexSyncInfo {
  if (!isRecord(value)) return false;
  return (
    typeof value.stale === "boolean" &&
    typeof value.syncing === "boolean" &&
    (value.error === null || typeof value.error === "string") &&
    typeof value.hashMissingCount === "number" &&
    typeof value.archiveSource === "string"
  );
}

function parseIndexResponse(value: unknown): LoanIndexApiResponse {
  if (!isRecord(value) || value.ok !== true) {
    const errorRecord = isRecord(value) && isRecord(value.error) ? value.error : null;
    const code =
      errorRecord && typeof errorRecord.code === "string"
        ? errorRecord.code
        : "INDEX_UNAVAILABLE";
    const message =
      errorRecord && typeof errorRecord.message === "string"
        ? errorRecord.message
        : "Loan index request failed.";
    throw new LoanIndexClientError(code, message);
  }
  if (
    value.source !== "persistent-event-index" ||
    !Array.isArray(value.events) ||
    !isCheckpoint(value.checkpoint) ||
    !isSyncInfo(value.sync)
  ) {
    throw new LoanIndexClientError("INDEX_INVALID_RESPONSE", "Loan index response was invalid.");
  }
  return value as unknown as LoanIndexApiResponse;
}

/** Fetch the server-side index snapshot for a wallet or a single loan ID. */
export async function fetchLoanIndex(
  params: { address?: string; loanId?: string; refresh?: boolean } = {},
  timeoutMs = 20_000,
): Promise<LoanIndexApiResponse> {
  const search = new URLSearchParams();
  if (params.address) search.set("address", params.address);
  if (params.loanId) search.set("loanId", params.loanId);
  if (params.refresh) search.set("refresh", "1");
  const query = search.toString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch(`/api/index${query ? `?${query}` : ""}`, {
      cache: "no-store",
      signal: controller.signal,
    });
  } catch {
    clearTimeout(timer);
    throw new LoanIndexClientError("INDEX_UNAVAILABLE", "Loan index server could not be reached.");
  }
  clearTimeout(timer);
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return parseIndexResponse(data);
}

function gapWarning(gap: LoanIndexGap, language: MessageLanguage): string {
  if (language === "id") {
    return `Cakupan event tidak lengkap untuk ledger ${gap.fromLedger}–${gap.toLedger} karena berada di luar jendela retensi RPC. Sumber arsip yang diperlukan: ${gap.archiveSource}`;
  }
  return `Event coverage is incomplete for ledgers ${gap.fromLedger}–${gap.toLedger} because they are outside the RPC retention window. Required archive source: ${gap.archiveSource}`;
}

export function describeLoanIndexWarnings(
  checkpoint: LoanIndexCheckpoint,
  sync: LoanIndexSyncInfo,
  language: MessageLanguage,
  failedLoanReads = 0,
): string[] {
  const warnings: string[] = [];
  if (sync.error) {
    warnings.push(
      language === "id"
        ? `Sinkronisasi indeks terakhir gagal (${sync.error}). Salinan event yang tersimpan tetap ditampilkan, tetapi bisa tertinggal.`
        : `The last index sync failed (${sync.error}). Stored event copies are still shown, but may lag behind.`,
    );
  }
  if (checkpoint.lastSyncedAt === null) {
    warnings.push(
      language === "id"
        ? "Indeks riwayat belum selesai disinkronkan pertama kali; daftar dan riwayat bisa belum lengkap."
        : "The history index has not completed its first sync; lists and history may be incomplete.",
    );
  } else if (sync.lagLedgers !== null && sync.lagLedgers > 0) {
    warnings.push(
      language === "id"
        ? `Indeks tertinggal ${sync.lagLedgers} ledger dari RPC; muat ulang untuk menyinkronkan.`
        : `The index is ${sync.lagLedgers} ledgers behind RPC; refresh to sync.`,
    );
  } else if (sync.stale) {
    warnings.push(
      language === "id"
        ? "Status indeks mungkin tertinggal; muat ulang untuk menyinkronkan riwayat terbaru."
        : "The index may be lagging; refresh to sync the latest history.",
    );
  }
  for (const gap of checkpoint.gaps) {
    warnings.push(gapWarning(gap, language));
  }
  if (sync.hashMissingCount > 0) {
    warnings.push(
      language === "id"
        ? `${sync.hashMissingCount} event belum memiliki hash transaksi yang terverifikasi. Indeks akan mencoba sinkronisasi ulang; tautan explorer tidak ditampilkan sampai hash tersedia.`
        : `${sync.hashMissingCount} event(s) do not have a verified transaction hash yet. The index will retry sync; explorer links stay hidden until hashes are available.`,
    );
  }
  if (checkpoint.skippedInvalidEvents > 0) {
    warnings.push(
      language === "id"
        ? `${checkpoint.skippedInvalidEvents} event tidak valid dilewati dan tidak disimpan.`
        : `${checkpoint.skippedInvalidEvents} invalid event(s) were skipped and not stored.`,
    );
  }
  if (failedLoanReads > 0) {
    warnings.push(
      language === "id"
        ? `${failedLoanReads} ID pinjaman tidak dapat dibaca dari kontrak dan dilewati.`
        : `${failedLoanReads} stored loan ID(s) could not be read from the contract and were skipped.`,
    );
  }
  return warnings;
}

function buildIndexWarnings(
  api: LoanIndexApiResponse | null,
  apiError: LoanIndexClientError | null,
  language: MessageLanguage,
  failedLoanReads: number,
): string[] {
  if (!api) {
    const code = apiError?.code ?? "INDEX_UNAVAILABLE";
    return [
      language === "id"
        ? `Indeks riwayat server tidak dapat dihubungi (${code}). Daftar hanya memuat ID pinjaman yang diingat di browser ini; riwayat dan daftar mungkin belum lengkap.`
        : `The server history index could not be reached (${code}). The list only includes loan IDs remembered in this browser; history and list may be incomplete.`,
      ...describeLoanIndexWarnings(
        {
          lastScannedLedger: null,
          coverageStartLedger: null,
          lastSyncedAt: null,
          latestLedger: null,
          oldestLedger: null,
          retentionWindow: null,
          gaps: [],
          skippedInvalidEvents: 0,
        },
        {
          stale: true,
          syncing: false,
          error: null,
          lagLedgers: null,
          hashMissingCount: 0,
          archiveSource: "",
        },
        language,
        failedLoanReads,
      ).filter((warning) => !warning.startsWith("Indeks riwayat belum") && !warning.startsWith("The history index has not")),
    ];
  }
  return describeLoanIndexWarnings(api.checkpoint, api.sync, language, failedLoanReads);
}

/**
 * Persistent server index reader. Candidate IDs come from the indexed events
 * (by wallet) unioned with IDs remembered in this browser; every entry is
 * refreshed with `get_loan` so on-chain state remains the source of truth.
 */
export const serverLoanIndexReader: LoanIndexReader = {
  source: "persistent-event-index",
  async listLoans(
    address: string,
    language: MessageLanguage,
    options: LoanIndexListOptions = {},
  ): Promise<LoanIndexSnapshot> {
    let api: LoanIndexApiResponse | null = null;
    let apiError: LoanIndexClientError | null = null;
    try {
      api = await fetchLoanIndex({ address, refresh: options.refresh === true });
    } catch (error) {
      apiError =
        error instanceof LoanIndexClientError
          ? error
          : new LoanIndexClientError("INDEX_UNAVAILABLE", "Loan index request failed.");
    }

    const candidates = new Map<string, bigint>();
    if (api) {
      for (const event of api.events) {
        const parsed = parseLoanId(event.loanId);
        if (parsed) candidates.set(parsed.toString(), parsed);
      }
    }
    for (const id of loadRememberedLoanIds()) {
      candidates.set(id.toString(), id);
    }
    const ids = [...candidates.values()].sort((a, b) => (a > b ? -1 : a < b ? 1 : 0));
    const results = await Promise.allSettled(ids.map((id) => fetchLoan(id, language)));
    const entries: Loan[] = [];
    let rejected = 0;
    for (const result of results) {
      if (result.status === "fulfilled") {
        const loan = result.value;
        if (loan.lender === address || loan.borrower === address) entries.push(loan);
      } else {
        rejected += 1;
      }
    }
    if (api && entries.length === 0 && rejected > 0) {
      const first = results.find(
        (result): result is PromiseRejectedResult => result.status === "rejected",
      );
      throw first?.reason ?? new Error("Index lookup failed");
    }
    entries.sort((a, b) => (a.loanId > b.loanId ? -1 : a.loanId < b.loanId ? 1 : 0));
    const warnings = buildIndexWarnings(api, apiError, language, rejected);
    const status: LoanIndexStatus = !api
      ? "unavailable"
      : api.sync.stale ||
          api.sync.syncing ||
          api.checkpoint.lastSyncedAt === null
        ? "syncing"
        : "ready";
    return {
      status,
      source: api ? "persistent-event-index" : "local-fallback",
      entries,
      warnings,
      syncedAt: api?.checkpoint.lastSyncedAt ?? null,
      lagLedgers: api?.sync.lagLedgers ?? null,
      coverageStartLedger: api?.checkpoint.coverageStartLedger ?? null,
    };
  },
};
