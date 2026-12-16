/**
 * Client-side public metadata helpers. Only public wallet metadata and
 * transaction summaries are placed in localStorage; passkey private material
 * never exists in app storage (passkey-kit stores only public metadata in
 * IndexedDB as well).
 */
export interface StoredSession {
  keyId: string;
  contractId: string;
}

export interface StoredWalletSummary {
  keyId: string;
  contractId: string;
  nickname?: string;
  createdAt: number;
  lastUsedAt?: number;
}

export interface StoredHistoryEntry {
  id: string;
  kind: "deploy" | "usdc-transfer";
  status:
    | "pending"
    | "confirmed"
    | "failed"
    | "rejected"
    | "uncertain"
    | "submitted"
    | "expired";
  hash?: string;
  amountUsdc?: string;
  recipient?: string;
  createdAt: number;
  updatedAt: number;
  label: string;
}

const SESSION_KEY = "rowtop.wallet.session.v1";
const HISTORY_KEY = "rowtop.tx.history.v1";
const MAX_HISTORY = 20;

function isContractAddress(value: unknown): value is string {
  return typeof value === "string" && /^C[A-Z2-7]{55}$/.test(value);
}

function isKeyId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{8,1024}$/.test(value);
}

function parseJson(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function loadSession(): StoredSession | null {
  if (typeof window === "undefined") return null;
  try {
    const data = parseJson(window.localStorage.getItem(SESSION_KEY));
    if (!data || typeof data !== "object") return null;
    const record = data as Record<string, unknown>;
    if (!isKeyId(record.keyId) || !isContractAddress(record.contractId)) return null;
    return { keyId: record.keyId, contractId: record.contractId };
  } catch {
    return null;
  }
}

export function saveSession(session: StoredSession | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!session) {
      window.localStorage.removeItem(SESSION_KEY);
      return;
    }
    window.localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ keyId: session.keyId, contractId: session.contractId }),
    );
  } catch {
    // Ignore storage quota/privacy errors; the connected in-memory wallet remains usable.
  }
}

function isHistoryStatus(value: unknown): value is StoredHistoryEntry["status"] {
  return (
    value === "pending" ||
    value === "confirmed" ||
    value === "failed" ||
    value === "rejected" ||
    value === "uncertain" ||
    value === "submitted" ||
    value === "expired"
  );
}

export function loadHistory(): StoredHistoryEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const data = parseJson(window.localStorage.getItem(HISTORY_KEY));
    if (!Array.isArray(data)) return [];
    return data
      .filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
      .map((item): StoredHistoryEntry | null => {
        const { id, kind, status, hash, amountUsdc, recipient, createdAt, updatedAt, label } = item;
        if (
          typeof id !== "string" ||
          (kind !== "deploy" && kind !== "usdc-transfer") ||
          !isHistoryStatus(status) ||
          typeof createdAt !== "number" ||
          typeof updatedAt !== "number" ||
          typeof label !== "string"
        ) {
          return null;
        }
        return {
          id,
          kind,
          status,
          ...(typeof hash === "string" && /^[0-9a-f]{64}$/.test(hash) ? { hash } : {}),
          ...(typeof amountUsdc === "string" && /^\d+(\.\d{1,7})?$/.test(amountUsdc)
            ? { amountUsdc }
            : {}),
          ...(isContractAddress(recipient) ? { recipient } : {}),
          createdAt,
          updatedAt,
          label: label.slice(0, 120),
        };
      })
      .filter((item): item is StoredHistoryEntry => item !== null)
      .slice(0, MAX_HISTORY);
  } catch {
    return [];
  }
}

export function saveHistory(entries: StoredHistoryEntry[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(entries.slice(0, MAX_HISTORY)));
  } catch {
    // Best-effort local history only.
  }
}

export function appendHistory(entry: StoredHistoryEntry): StoredHistoryEntry[] {
  const entries = [entry, ...loadHistory().filter((existing) => existing.id !== entry.id)].slice(
    0,
    MAX_HISTORY,
  );
  saveHistory(entries);
  return entries;
}

export function updateHistoryEntry(
  id: string,
  updates: Partial<Omit<StoredHistoryEntry, "id" | "kind" | "createdAt">>,
): StoredHistoryEntry[] {
  const entries = loadHistory().map((entry) =>
    entry.id === id ? { ...entry, ...updates, updatedAt: Date.now() } : entry,
  );
  saveHistory(entries);
  return entries;
}
