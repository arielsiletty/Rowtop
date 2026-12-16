import { describe, expect, it } from "vitest";
import {
  RELAY_RATE_LIMITS,
  SlidingWindowRateLimiter,
  extractClientIp,
} from "@/lib/relay/rate-limit";

describe("SlidingWindowRateLimiter", () => {
  it("allows requests up to the limit and then blocks with a retry delay", () => {
    const limiter = new SlidingWindowRateLimiter(2, 10_000);
    expect(limiter.check("ip-1", 1_000)).toEqual({
      allowed: true,
      remaining: 1,
      retryAfterSeconds: 0,
    });
    expect(limiter.check("ip-1", 2_000)).toEqual({
      allowed: true,
      remaining: 0,
      retryAfterSeconds: 0,
    });
    const blocked = limiter.check("ip-1", 3_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBe(8);
  });

  it("isolates keys and slides the window", () => {
    const limiter = new SlidingWindowRateLimiter(1, 1_000);
    expect(limiter.check("a", 0).allowed).toBe(true);
    expect(limiter.check("a", 500).allowed).toBe(false);
    expect(limiter.check("b", 500).allowed).toBe(true);
    expect(limiter.check("a", 1_000).allowed).toBe(true);
    expect(limiter.check("a", 1_500).allowed).toBe(false);
    expect(limiter.check("a", 2_000).allowed).toBe(true);
  });

  it("resets all counters", () => {
    const limiter = new SlidingWindowRateLimiter(1, 60_000);
    expect(limiter.check("a", 0).allowed).toBe(true);
    expect(limiter.check("a", 1).allowed).toBe(false);
    limiter.reset();
    expect(limiter.check("a", 2).allowed).toBe(true);
  });

  it("prunes stale keys when the map grows", () => {
    const limiter = new SlidingWindowRateLimiter(2, 100);
    for (let i = 0; i < 5010; i += 1) {
      expect(limiter.check(`key-${i}`, i).allowed).toBe(true);
    }
    // Old single-hit keys expired at now=5100 and should have been pruned.
    expect(limiter.check("key-0", 5_100).allowed).toBe(true);
  });

  it("rejects invalid constructor arguments", () => {
    expect(() => new SlidingWindowRateLimiter(0, 1_000)).toThrow();
    expect(() => new SlidingWindowRateLimiter(1.5, 1_000)).toThrow();
    expect(() => new SlidingWindowRateLimiter(1, 0)).toThrow();
    expect(RELAY_RATE_LIMITS.perIp.limit).toBeGreaterThan(0);
    expect(RELAY_RATE_LIMITS.statusPerIp.limit).toBeGreaterThan(0);
  });
});

describe("extractClientIp", () => {
  it("prefers x-real-ip, then first x-forwarded-for entry, then local", () => {
    const withReal = new Request("http://localhost/api/relay", {
      headers: { "x-real-ip": "203.0.113.5", "x-forwarded-for": "198.51.100.1" },
    });
    expect(extractClientIp(withReal)).toBe("203.0.113.5");

    const forwarded = new Request("http://localhost/api/relay", {
      headers: { "x-forwarded-for": " 198.51.100.1 , 10.0.0.2" },
    });
    expect(extractClientIp(forwarded)).toBe("198.51.100.1");

    const bare = new Request("http://localhost/api/relay");
    expect(extractClientIp(bare)).toBe("local");
  });

  it("caps oversized header values", () => {
    const huge = "9".repeat(200);
    const request = new Request("http://localhost/api/relay", {
      headers: { "x-real-ip": huge },
    });
    expect(extractClientIp(request).length).toBe(64);
  });
});
