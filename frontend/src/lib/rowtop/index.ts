import type { MessageLanguage } from "../passkey/errors";
import { fetchLoan } from "./client";
import type { Loan } from "./abi";
import { parseLoanId } from "./grams";

/**
 * Read interface for the home loan lists. Task 10 replaces the local
 * implementation below with a persistent event index; the UI only depends on
 * this interface. Loan detail never depends on the index: it always reads
 * `get_loan(loanId)` directly from the contract.
 */
export type LoanIndexStatus = "ready" | "syncing" | "unavailable";

export interface LoanIndexSnapshot {
  status: LoanIndexStatus;
  source: string;
  entries: Loan[];
  warnings: string[];
}

export interface LoanIndexReader {
  readonly source: string;
  listLoans(address: string, language: MessageLanguage): Promise<LoanIndexSnapshot>;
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

/**
 * Interim reader used while the persistent event index is not built yet. It
 * resolves remembered IDs through `get_loan` so role filtering and balances
 * always reflect current on-chain state.
 */
export const localLoanIndexReader: LoanIndexReader = {
  source: "local",
  async listLoans(address: string, language: MessageLanguage): Promise<LoanIndexSnapshot> {
    const ids = loadRememberedLoanIds();
    if (ids.length === 0) {
      return { status: "ready", source: "local", entries: [], warnings: [] };
    }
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
    if (entries.length === 0 && rejected > 0) {
      const first = results.find(
        (result): result is PromiseRejectedResult => result.status === "rejected",
      );
      throw first?.reason ?? new Error("Index lookup failed");
    }
    entries.sort((a, b) => (a.loanId > b.loanId ? -1 : a.loanId < b.loanId ? 1 : 0));
    return {
      status: "ready",
      source: "local",
      entries,
      warnings:
        rejected > 0
          ? [
              language === "id"
                ? `${rejected} ID pinjaman tersimpan tidak dapat dibaca dari kontrak dan dilewati.`
                : `${rejected} stored loan ID could not be read from the contract and was skipped.`,
            ]
          : [],
    };
  },
};
