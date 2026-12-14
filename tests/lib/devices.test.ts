import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Client, InStatement } from '@libsql/client';
import { NextRequest, NextResponse } from 'next/server';
import { freshDb } from '../helpers';
import { signDeviceToken, signToken, type JWTPayload } from '@/lib/auth';
import {
  LAST_SEEN_INTERVAL_MS,
  isDeviceActive,
  listDevices,
  recordDeviceStatements,
  revokeDevice,
} from '@/lib/devices';
import { approvePairing, collectDeviceToken, createPairing } from '@/lib/device-pairing';
import { checkToken, withAuth } from '@/lib/middleware';
import { legacyNameKey } from '@/lib/players';
import * as dbModule from '@/lib/db';

const TEST_SECRET = 'test-secret-0123456789abcdef0123456789';
const NOW = Date.now();
const DAY = 24 * 60 * 60 * 1000;

let db: Client;
let alex: number;
let bob: number;
let ipCounter = 0;

async function addUser(name: string): Promise<number> {
  const res = await db.execute({
    sql: `INSERT INTO users (username, username_key, email, password) VALUES (?, ?, ?, 'hash')`,
    args: [name, legacyNameKey(name), `${name.toLowerCase()}@test.com`],
  });
  return Number(res.lastInsertRowid);
}

/** A device row inserted directly, bypassing pairing. */
async function addDevice(id: string, userId: number, createdAt = NOW, expiresAt = NOW + 180 * DAY): Promise<void> {
  await db.execute({
    sql: `INSERT INTO devices (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`,
    args: [id, userId, createdAt, expiresAt],
  });
}

async function lastSeen(id: string): Promise<number | null> {
  const { rows } = await db.execute({ sql: `SELECT last_seen_at FROM devices WHERE id = ?`, args: [id] });
  return rows[0].last_seen_at === null ? null : Number(rows[0].last_seen_at);
}

/** Make db.execute reject the last-seen UPDATE only; other statements run. */
function failLastSeenWrite() {
  const real = db.execute.bind(db);
  return vi.spyOn(db, 'execute').mockImplementation((async (stmt: InStatement) => {
    const sql = typeof stmt === 'string' ? stmt : stmt.sql;
    if (sql.trimStart().startsWith('UPDATE devices SET last_seen_at')) throw new Error('database is locked');
    return real(stmt);
  }) as Client['execute']);
}

/** Pair a device for `userId` through the real flow and return its token. */
async function pair(userId: number, now = NOW): Promise<string> {
  const created = await createPairing(db, `10.9.0.${++ipCounter}`, now);
  if (!created.ok) throw new Error('rate limited');
  await approvePairing(db, userId, created.pairing.user_code, now);
  const got = await collectDeviceToken(db, created.pairing.device_code, now);
  if (got.status !== 'ok') throw new Error(got.status);
  return got.token;
}

const device = (jti: string | undefined, userId: number): JWTPayload => ({
  userId,
  username: 'x',
  email: 'x@test.com',
  device: true,
  jti,
});

beforeAll(async () => {
  db = await freshDb();
  alex = await addUser('Alex');
  bob = await addUser('Bob');
});

beforeEach(async () => {
  vi.stubEnv('JWT_SECRET', TEST_SECRET);
  await db.execute(`DELETE FROM devices`);
  await db.execute(`DELETE FROM rate_limits`);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('isDeviceActive', () => {
  it('accepts a device with a row of the same user and records it as seen', async () => {
    await addDevice('d1', alex);
    expect(await isDeviceActive(db, device('d1', alex), NOW + 1000)).toBe(true);
    expect(await lastSeen('d1')).toBe(NOW + 1000);
  });

  it('refuses a token without a jti (issued before device records)', async () => {
    expect(await isDeviceActive(db, device(undefined, alex), NOW)).toBe(false);
    expect(await isDeviceActive(db, device('', alex), NOW)).toBe(false);
  });

  it('refuses an unknown, revoked, foreign or expired device', async () => {
    expect(await isDeviceActive(db, device('nope', alex), NOW)).toBe(false);

    await addDevice('d1', alex);
    expect(await revokeDevice(db, alex, 'd1')).toBe(true);
    expect(await isDeviceActive(db, device('d1', alex), NOW)).toBe(false);

    await addDevice('d2', alex);
    expect(await isDeviceActive(db, device('d2', bob), NOW)).toBe(false);

    await addDevice('d3', alex, NOW - 200 * DAY, NOW - DAY);
    expect(await isDeviceActive(db, device('d3', alex), NOW)).toBe(false);
  });

  it('writes last_seen_at at most once per interval', async () => {
    await addDevice('d1', alex);
    const execute = vi.spyOn(db, 'execute');
    await isDeviceActive(db, device('d1', alex), NOW);
    expect(execute).toHaveBeenCalledTimes(2);

    execute.mockClear();
    await isDeviceActive(db, device('d1', alex), NOW + LAST_SEEN_INTERVAL_MS - 1);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(await lastSeen('d1')).toBe(NOW);

    await isDeviceActive(db, device('d1', alex), NOW + LAST_SEEN_INTERVAL_MS);
    expect(await lastSeen('d1')).toBe(NOW + LAST_SEEN_INTERVAL_MS);
  });

  it('still accepts the device when the last-seen write fails, and logs the error (#133)', async () => {
    await addDevice('d1', alex);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    failLastSeenWrite();
    expect(await isDeviceActive(db, device('d1', alex), NOW)).toBe(true);
    expect(logged).toHaveBeenCalledWith(
      'Could not record device last seen:',
      expect.objectContaining({ message: 'database is locked' })
    );
    vi.restoreAllMocks();
    expect(await lastSeen('d1')).toBeNull();
  });

  it('does not move last_seen_at back when a slower request writes late', async () => {
    await addDevice('d1', alex);
    await isDeviceActive(db, device('d1', alex), NOW + LAST_SEEN_INTERVAL_MS);
    // A request that started earlier and read the row before that write.
    await db.execute({
      sql: `UPDATE devices SET last_seen_at = ?
            WHERE id = ? AND (last_seen_at IS NULL OR last_seen_at <= ?)`,
      args: [NOW, 'd1', NOW - LAST_SEEN_INTERVAL_MS],
    });
    expect(await lastSeen('d1')).toBe(NOW + LAST_SEEN_INTERVAL_MS);
  });
});

describe('listDevices', () => {
  it("lists the user's unexpired devices newest first, with ISO times", async () => {
    await addDevice('old', alex, NOW - 2 * DAY);
    await addDevice('new', alex, NOW - DAY);
    await addDevice('expired', alex, NOW - 200 * DAY, NOW - 1);
    await addDevice('bobs', bob);
    await isDeviceActive(db, device('new', alex), NOW);

    expect(await listDevices(db, alex, NOW)).toEqual([
      {
        id: 'new',
        created_at: new Date(NOW - DAY).toISOString(),
        expires_at: new Date(NOW + 180 * DAY).toISOString(),
        last_seen_at: new Date(NOW).toISOString(),
      },
      {
        id: 'old',
        created_at: new Date(NOW - 2 * DAY).toISOString(),
        expires_at: new Date(NOW + 180 * DAY).toISOString(),
        last_seen_at: null,
      },
    ]);
    expect((await listDevices(db, bob, NOW)).map((d) => d.id)).toEqual(['bobs']);
  });

  it('returns an empty list for a user without devices', async () => {
    expect(await listDevices(db, alex, NOW)).toEqual([]);
  });
});

describe('revokeDevice', () => {
  it("refuses another user's device, an unknown id and an over-long id", async () => {
    await addDevice('d1', alex);
    expect(await revokeDevice(db, bob, 'd1')).toBe(false);
    expect(await revokeDevice(db, alex, 'nope')).toBe(false);
    expect(await revokeDevice(db, alex, '')).toBe(false);
    expect(await revokeDevice(db, alex, 'x'.repeat(65))).toBe(false);
    expect((await listDevices(db, alex, NOW)).map((d) => d.id)).toEqual(['d1']);
  });
});

describe('recording devices when a token is collected', () => {
  it('writes one row whose id is the token jti', async () => {
    const token = await pair(alex);
    const check = await checkToken(token);
    expect(check).toMatchObject({ status: 'ok', user: { userId: alex, device: true } });
    const jti = (check as { user: JWTPayload }).user.jti;
    const { rows } = await db.execute(`SELECT id, user_id, created_at, expires_at FROM devices`);
    expect(rows.map((r) => [r.id, Number(r.user_id), Number(r.created_at), Number(r.expires_at)])).toEqual([
      [jti, alex, NOW, NOW + 180 * DAY],
    ]);
  });

  it('writes no row for a pairing that is no longer approved', async () => {
    const results = await db.batch(recordDeviceStatements('ghost', alex, 999_999, NOW, NOW + DAY), 'write');
    expect(results[1].rowsAffected).toBe(0);
    expect(await listDevices(db, alex, NOW)).toEqual([]);
  });

  it('deletes device rows that expired more than a day ago', async () => {
    await addDevice('stale', alex, NOW - 200 * DAY, NOW - 2 * DAY);
    await addDevice('recent', alex, NOW - 200 * DAY, NOW - DAY / 2);
    await pair(bob);
    const { rows } = await db.execute({ sql: `SELECT id FROM devices WHERE user_id = ?`, args: [alex] });
    expect(rows.map((r) => r.id)).toEqual(['recent']);
  });
});

describe('withAuth and checkToken with device tokens', () => {
  const handler = vi.fn(async (_req: NextRequest, u: JWTPayload) => NextResponse.json({ id: u.userId }));
  const call = (token: string) =>
    withAuth(new NextRequest('http://test/api/x', { headers: { authorization: `Bearer ${token}` } }), handler);

  it('accepts a paired device until it is revoked; other devices and web sessions keep working', async () => {
    const first = await pair(alex);
    const second = await pair(alex);
    const web = await signToken({ userId: alex, username: 'Alex', email: 'alex@test.com' });
    for (const token of [first, second, web]) expect((await call(token)).status).toBe(200);

    const [revoked] = await listDevices(db, alex);
    expect(await revokeDevice(db, alex, revoked.id)).toBe(true);
    const tokensById = new Map<string, string>();
    for (const token of [first, second]) {
      const check = await checkToken(token);
      if (check.status === 'ok') tokensById.set(check.user.jti!, token);
    }
    expect(tokensById.size).toBe(1);
    expect(tokensById.has(revoked.id)).toBe(false);

    const statuses = await Promise.all([first, second, web].map(async (t) => (await call(t)).status));
    expect(statuses.sort()).toEqual([200, 200, 401]);
  });

  it('refuses a device token from before device records (no jti) with 401', async () => {
    const legacy = await signDeviceToken({ userId: alex, username: 'Alex', email: 'alex@test.com' }, { jti: 'x' });
    // A token without jti, as issued before #109.
    const { SignJWT } = await import('jose');
    const old = await new SignJWT({ userId: alex, username: 'Alex', email: 'alex@test.com', device: true })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('180d')
      .sign(new TextEncoder().encode(TEST_SECRET));
    for (const token of [legacy, old]) {
      expect(await checkToken(token)).toEqual({ status: 'device_revoked' });
      const res = await call(token);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'Invalid token' });
    }
  });

  it('lets a device request through when the last-seen write fails, without logging the token (#133)', async () => {
    const token = await pair(alex);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    failLastSeenWrite();
    handler.mockClear();
    const res = await call(token);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: alex });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalled();
    const output = logged.mock.calls
      .flat()
      .map((a) => (a instanceof Error ? `${a.message} ${a.stack}` : String(a)))
      .join(' ');
    expect(output).not.toContain(token);
  });

  it('checks a web session token without any database call', async () => {
    const web = await signToken({ userId: alex, username: 'Alex', email: 'alex@test.com' });
    const getDb = vi.spyOn(dbModule, 'getDb');
    const calls = (['execute', 'batch', 'executeMultiple', 'transaction', 'migrate'] as const).map((m) =>
      vi.spyOn(db, m)
    );
    expect(await checkToken(web)).toMatchObject({ status: 'ok', user: { userId: alex } });
    expect((await call(web)).status).toBe(200);
    expect(getDb).not.toHaveBeenCalled();
    for (const spy of calls) expect(spy).not.toHaveBeenCalled();

    // Control: the same spies do see the lookup of a device token.
    const deviceToken = await pair(alex);
    calls.forEach((spy) => spy.mockClear());
    expect(await checkToken(deviceToken)).toMatchObject({ status: 'ok' });
    expect(getDb).toHaveBeenCalled();
    expect(calls[0]).toHaveBeenCalled();
  });

  it('returns 500 when the device check fails', async () => {
    const token = await pair(alex);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(db, 'execute').mockRejectedValue(new Error('db down'));
    const res = await call(token);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal server error' });
  });
});
