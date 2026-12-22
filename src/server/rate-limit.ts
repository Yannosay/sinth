/**
 * Limits how often something may happen, for sign-in and other routes worth protecting. Imported as
 * `@yannosay/sinth/server`.
 */

export interface RateLimitOptions {
  /** Allowed attempts per window. */
  limit: number;
  /** Length of the window in seconds. */
  window: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  /** Seconds until another attempt is allowed; 0 when it already is. */
  retryAfter: number;
}

export interface RateLimiter {
  check(key: string): RateLimitResult;
  reset(key: string): void;
}

const MAX_KEYS = 50_000;

/** Counts attempts in the memory of this process, over a sliding window. */
export function rateLimit(options: RateLimitOptions): RateLimiter {
  const { limit } = options;
  const span = options.window * 1000;
  if (!Number.isInteger(limit) || limit < 1) throw new Error("rateLimit(): limit must be a whole number above 0");
  if (!(span > 0)) throw new Error("rateLimit(): window must be a positive number of seconds");
  const attempts = new Map<string, number[]>();

  // Keys are kept in the order of their last attempt, so the oldest come first.
  const evict = (now: number): void => {
    for (const [key, times] of attempts) {
      if (attempts.size < MAX_KEYS && times[times.length - 1] > now - span) break;
      attempts.delete(key);
    }
  };

  return {
    check(key) {
      const now = Date.now();
      const recent = (attempts.get(key) ?? []).filter(t => t > now - span);
      const allowed = recent.length < limit;
      if (allowed) recent.push(now);
      attempts.delete(key);
      evict(now);
      attempts.set(key, recent);
      return { allowed, remaining: limit - recent.length, retryAfter: recent.length < limit ? 0 : Math.max(1, Math.ceil((recent[0] + span - now) / 1000)) };
    },
    reset(key) {
      attempts.delete(key);
    },
  };
}
