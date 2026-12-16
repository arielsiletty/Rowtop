/**
 * In-memory idempotency cache keyed by client-generated request IDs. It locks
 * concurrent duplicate submits and replays the recorded response for retries
 * (including uncertain outcomes) without calling the relayer twice.
 */
export type IdempotencyEntry =
  | {
      state: "in-flight";
      createdAt: number;
      fingerprint: string;
    }
  | {
      state: "completed";
      createdAt: number;
      fingerprint: string;
      status: number;
      body: unknown;
    };

export type IdempotencyAcquireResult =
  | { kind: "new" }
  | { kind: "in-flight" }
  | { kind: "mismatch" }
  | { kind: "cached"; status: number; body: unknown };

export class InMemoryIdempotencyStore {
  private readonly entries = new Map<string, IdempotencyEntry>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;

  constructor(ttlMs = 15 * 60_000, maxEntries = 1000) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
  }

  private prune(nowMs: number): void {
    for (const [key, entry] of this.entries) {
      if (nowMs - entry.createdAt > this.ttlMs) this.entries.delete(key);
    }
    if (this.entries.size >= this.maxEntries) {
      const oldest = [...this.entries.entries()].sort((a, b) => a[1].createdAt - b[1].createdAt);
      for (const [key] of oldest.slice(0, Math.max(1, oldest.length - this.maxEntries + 1))) {
        if (this.entries.get(key)?.state !== "in-flight") this.entries.delete(key);
      }
    }
  }

  acquire(key: string, fingerprint: string, nowMs: number = Date.now()): IdempotencyAcquireResult {
    this.prune(nowMs);
    const existing = this.entries.get(key);
    if (!existing) {
      this.entries.set(key, { state: "in-flight", createdAt: nowMs, fingerprint });
      return { kind: "new" };
    }
    if (existing.fingerprint !== fingerprint) return { kind: "mismatch" };
    if (existing.state === "in-flight") return { kind: "in-flight" };
    return { kind: "cached", status: existing.status, body: existing.body };
  }

  complete(key: string, fingerprint: string, status: number, body: unknown): void {
    const existing = this.entries.get(key);
    if (!existing || existing.fingerprint !== fingerprint) return;
    this.entries.set(key, {
      state: "completed",
      createdAt: existing.createdAt,
      fingerprint,
      status,
      body,
    });
  }

  release(key: string, fingerprint: string): void {
    const existing = this.entries.get(key);
    if (existing && existing.state === "in-flight" && existing.fingerprint === fingerprint) {
      this.entries.delete(key);
    }
  }

  clear(): void {
    this.entries.clear();
  }
}

export const relayIdempotency = new InMemoryIdempotencyStore();
