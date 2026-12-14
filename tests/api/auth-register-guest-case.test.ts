import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { Client } from '@libsql/client';
import { freshDb } from '../helpers';
import { POST as register } from '@/app/api/auth/register/route';

// Register hashes passwords at bcrypt cost 12; at cost 4 the parallel
// registrations here stay well inside the timeout on a busy machine (#122).
// Hashes are still real bcrypt, so login and compare() work as usual.
vi.mock('bcryptjs', () => import('../fast-bcrypt'));

// Issue #112: legacy data can hold two guests whose names differ only in
// case. users.username has a case-sensitive UNIQUE, so claiming the
// lowest-id guest and renaming it to the other guest's exact name must
// answer 409, not 500.

const TEST_SECRET = 'test-secret-0123456789abcdef0123456789';

let db: Client;

beforeAll(async () => {
  db = await freshDb();
});

beforeEach(() => {
  vi.stubEnv('JWT_SECRET', TEST_SECRET);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function post(body: unknown): NextRequest {
  return new NextRequest('http://test/api/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function insertGuest(username: string, key: string): Promise<number> {
  const res = await db.execute({
    sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, ?, 1)`,
    args: [username, key, `guest+${username}@players.local`, 'x'],
  });
  return Number(res.lastInsertRowid);
}

describe('POST /api/auth/register with case-variant legacy guests', () => {
  it('returns 409 when claiming the lowest-id guest would collide on username', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const lower = await insertGuest('ana', 'ana');
    const upper = await insertGuest('Ana', 'ana');

    const res = await register(post({ username: 'Ana', email: 'ana@test.com', password: 'secret1' }));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'Username or email already taken' });
    expect(res.headers.get('set-cookie')).toBeNull();

    // Both guests are left untouched.
    const { rows } = await db.execute({
      sql: 'SELECT id, username, email, is_guest FROM users WHERE id IN (?, ?) ORDER BY id',
      args: [lower, upper],
    });
    expect(rows.map((r) => [Number(r.id), r.username, r.email, Number(r.is_guest)])).toEqual([
      [lower, 'ana', 'guest+ana@players.local', 1],
      [upper, 'Ana', 'guest+Ana@players.local', 1],
    ]);
  });

  it('still claims the lowest-id guest when the exact name does not collide', async () => {
    const lower = await insertGuest('bea', 'bea');
    await insertGuest('Bea', 'bea');

    // Renaming guest "bea" to "bea" collides with nothing.
    const res = await register(post({ username: 'bea', email: 'bea@test.com', password: 'secret1' }));
    expect(res.status).toBe(201);
    expect((await res.json()).userId).toBe(lower);
  });

  it('rethrows other database errors from the claim as 500', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    await insertGuest('Cleo', 'cleo');
    const dbModule = await import('@/lib/db');
    const real = await dbModule.getDb();
    vi.spyOn(dbModule, 'getDb').mockResolvedValue(
      new Proxy(real, {
        get(target, prop, receiver) {
          if (prop === 'execute') {
            return async (stmt: { sql: string }) => {
              if (typeof stmt === 'object' && stmt.sql.trimStart().startsWith('UPDATE users')) {
                throw new Error('disk I/O error');
              }
              return target.execute(stmt);
            };
          }
          return Reflect.get(target, prop, receiver);
        },
      })
    );

    const res = await register(post({ username: 'cleo', email: 'cleo@test.com', password: 'secret1' }));
    expect(res.status).toBe(500);
    expect(logged).toHaveBeenCalledWith(expect.objectContaining({ message: 'disk I/O error' }));
  });
});
