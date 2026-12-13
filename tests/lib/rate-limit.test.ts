import { beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '@libsql/client';
import { freshDb } from '../helpers';
import { hitRateLimit, RATE_LIMIT_WINDOW_MS } from '@/lib/rate-limit';

let db: Client;
// The start of a window, far from the epoch so tests do not share windows by accident.
const T0 = 1_000 * RATE_LIMIT_WINDOW_MS;

beforeAll(async () => {
  db = await freshDb();
});

describe('hitRateLimit', () => {
  it('allows `limit` attempts per window and refuses the next', async () => {
    for (let i = 0; i < 3; i++) {
      expect((await hitRateLimit(db, 'a', 3, T0 + i)).allowed).toBe(true);
    }
    const refused = await hitRateLimit(db, 'a', 3, T0 + 60_000);
    expect(refused.allowed).toBe(false);
    // 9 minutes left in the window.
    expect(refused.retryAfter).toBe(540);
  });

  it('counts each key separately', async () => {
    await hitRateLimit(db, 'b', 1, T0);
    expect((await hitRateLimit(db, 'b', 1, T0)).allowed).toBe(false);
    expect((await hitRateLimit(db, 'c', 1, T0)).allowed).toBe(true);
  });

  it('starts again in the next window and deletes old windows', async () => {
    await hitRateLimit(db, 'd', 1, T0);
    expect((await hitRateLimit(db, 'd', 1, T0 + RATE_LIMIT_WINDOW_MS - 1)).allowed).toBe(false);
    expect((await hitRateLimit(db, 'd', 1, T0 + RATE_LIMIT_WINDOW_MS)).allowed).toBe(true);
    const { rows } = await db.execute({
      sql: `SELECT COUNT(*) AS n FROM rate_limits WHERE window_start < ?`,
      args: [T0 + RATE_LIMIT_WINDOW_MS],
    });
    expect(Number(rows[0].n)).toBe(0);
  });

  it('counts concurrent attempts exactly', async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, () => hitRateLimit(db, 'e', 5, T0 + 2 * RATE_LIMIT_WINDOW_MS))
    );
    expect(results.filter((r) => r.allowed)).toHaveLength(5);
  });
});
