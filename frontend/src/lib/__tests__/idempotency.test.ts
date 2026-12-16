import { describe, expect, it } from "vitest";
import { InMemoryIdempotencyStore } from "@/lib/relay/idempotency";

describe("InMemoryIdempotencyStore", () => {
  it("locks concurrent duplicates and replays completed responses", () => {
    const store = new InMemoryIdempotencyStore(60_000, 10);
    expect(store.acquire("key-1", "fp-a", 1_000)).toEqual({ kind: "new" });
    expect(store.acquire("key-1", "fp-a", 1_100)).toEqual({ kind: "in-flight" });
    expect(store.acquire("key-1", "fp-b", 1_200)).toEqual({ kind: "mismatch" });

    store.complete("key-1", "fp-a", 200, { ok: true, hash: "abc" });
    expect(store.acquire("key-1", "fp-a", 1_300)).toEqual({
      kind: "cached",
      status: 200,
      body: { ok: true, hash: "abc" },
    });
    expect(store.acquire("key-1", "fp-b", 1_400)).toEqual({ kind: "mismatch" });
  });

  it("releases only matching in-flight entries", () => {
    const store = new InMemoryIdempotencyStore(60_000, 10);
    store.acquire("key-1", "fp-a", 1);
    store.release("key-1", "fp-other");
    expect(store.acquire("key-1", "fp-a", 2)).toEqual({ kind: "in-flight" });
    store.release("key-1", "fp-a");
    expect(store.acquire("key-1", "fp-a", 3)).toEqual({ kind: "new" });

    store.complete("key-1", "fp-a", 422, { ok: false });
    store.release("key-1", "fp-a");
    expect(store.acquire("key-1", "fp-a", 4)).toEqual({
      kind: "cached",
      status: 422,
      body: { ok: false },
    });
  });

  it("ignores complete calls for unknown keys or mismatched fingerprints", () => {
    const store = new InMemoryIdempotencyStore(60_000, 10);
    store.complete("missing", "fp", 200, {});
    store.acquire("key-1", "fp-a", 1);
    store.complete("key-1", "fp-b", 200, {});
    expect(store.acquire("key-1", "fp-a", 2)).toEqual({ kind: "in-flight" });
  });

  it("expires entries after the TTL", () => {
    const store = new InMemoryIdempotencyStore(1_000, 10);
    store.acquire("key-1", "fp-a", 0);
    expect(store.acquire("key-1", "fp-a", 1_001)).toEqual({ kind: "new" });
  });

  it("bounds memory by evicting oldest completed entries", () => {
    const store = new InMemoryIdempotencyStore(60_000, 2);
    store.acquire("old", "fp-old", 1);
    store.complete("old", "fp-old", 200, { id: "old" });
    store.acquire("mid", "fp-mid", 2);
    store.complete("mid", "fp-mid", 200, { id: "mid" });
    store.acquire("new", "fp-new", 3);

    // Adding a fourth key forces pruning of the oldest completed entry.
    expect(store.acquire("newest", "fp-newest", 4)).toEqual({ kind: "new" });
    expect(store.acquire("old", "fp-old", 5)).toEqual({ kind: "new" });
  });

  it("clears all entries", () => {
    const store = new InMemoryIdempotencyStore(60_000, 10);
    store.acquire("key-1", "fp-a", 1);
    store.clear();
    expect(store.acquire("key-1", "fp-a", 2)).toEqual({ kind: "new" });
  });
});
