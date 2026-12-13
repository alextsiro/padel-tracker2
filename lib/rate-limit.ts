import type { Client } from '@libsql/client';

/** Length of one rate-limit window: 10 minutes. */
export const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;

export interface RateLimitResult {
  /** False once the key used up its allowance for the current window. */
  allowed: boolean;
  /** Seconds until the current window ends (for a Retry-After header). */
  retryAfter: number;
}

/**
 * Count one attempt for `key` and report whether it is within `limit`
 * attempts per fixed 10-minute window. The counter lives in the database
 * (`rate_limits`, migration 3), so it holds across server instances and
 * restarts. The increment is a single upsert, so concurrent attempts cannot
 * both read the same count. Rejected attempts count too, so hammering does
 * not reopen the window. Rows from earlier windows are deleted on the way.
 */
export async function hitRateLimit(
  db: Client,
  key: string,
  limit: number,
  now: number = Date.now()
): Promise<RateLimitResult> {
  const windowStart = now - (now % RATE_LIMIT_WINDOW_MS);
  const [, res] = await db.batch(
    [
      { sql: `DELETE FROM rate_limits WHERE window_start < ?`, args: [windowStart] },
      {
        sql: `INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)
              ON CONFLICT(key, window_start) DO UPDATE SET count = count + 1
              RETURNING count`,
        args: [key, windowStart],
      },
    ],
    'write'
  );
  const count = Number(res.rows[0].count);
  return {
    allowed: count <= limit,
    retryAfter: Math.ceil((windowStart + RATE_LIMIT_WINDOW_MS - now) / 1000),
  };
}
