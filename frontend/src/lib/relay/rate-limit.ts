/**
 * Small in-memory sliding-window limiter for the MVP single-instance server.
 * Production deployments should back this with a shared store (Redis/KV).
 */
export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly windowMs: number;
  private readonly limit: number;

  constructor(limit: number, windowMs: number) {
    if (!Number.isInteger(limit) || limit < 1) throw new Error("limit must be a positive integer");
    if (!Number.isInteger(windowMs) || windowMs < 1) throw new Error("windowMs must be a positive integer");
    this.limit = limit;
    this.windowMs = windowMs;
  }

  check(key: string, nowMs: number = Date.now()): RateLimitResult {
    const cutoff = nowMs - this.windowMs;
    const existing = this.hits.get(key) ?? [];
    const recent = existing.filter((timestamp) => timestamp > cutoff);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      const retryAfterMs = Math.max(0, recent[0] + this.windowMs - nowMs);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
      };
    }
    recent.push(nowMs);
    this.hits.set(key, recent);
    if (this.hits.size > 5000) this.prune(nowMs);
    return {
      allowed: true,
      remaining: this.limit - recent.length,
      retryAfterSeconds: 0,
    };
  }

  reset(): void {
    this.hits.clear();
  }

  private prune(nowMs: number): void {
    const cutoff = nowMs - this.windowMs;
    for (const [key, timestamps] of this.hits) {
      const recent = timestamps.filter((timestamp) => timestamp > cutoff);
      if (recent.length === 0) this.hits.delete(key);
      else this.hits.set(key, recent);
    }
  }
}

export const RELAY_RATE_LIMITS = {
  perIp: { limit: 30, windowMs: 60_000 },
  global: { limit: 180, windowMs: 60_000 },
  statusPerIp: { limit: 120, windowMs: 60_000 },
  indexPerIp: { limit: 120, windowMs: 60_000 },
} as const;

export const relayIpLimiter = new SlidingWindowRateLimiter(
  RELAY_RATE_LIMITS.perIp.limit,
  RELAY_RATE_LIMITS.perIp.windowMs,
);
export const relayGlobalLimiter = new SlidingWindowRateLimiter(
  RELAY_RATE_LIMITS.global.limit,
  RELAY_RATE_LIMITS.global.windowMs,
);
export const statusLimiter = new SlidingWindowRateLimiter(
  RELAY_RATE_LIMITS.statusPerIp.limit,
  RELAY_RATE_LIMITS.statusPerIp.windowMs,
);
export const indexLimiter = new SlidingWindowRateLimiter(
  RELAY_RATE_LIMITS.indexPerIp.limit,
  RELAY_RATE_LIMITS.indexPerIp.windowMs,
);

export function extractClientIp(request: Request): string {
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  return "local";
}
