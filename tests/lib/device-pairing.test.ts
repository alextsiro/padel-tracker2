import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Client } from '@libsql/client';
import { decodeJwt } from 'jose';
import { freshDb } from '../helpers';
import {
  APPROVE_RATE_LIMIT,
  CODE_RATE_LIMIT,
  PAIRING_MIN_POLL_GAP_MS,
  SITE_CODE_RATE_LIMIT,
  USER_CODE_ALPHABET,
  approvePairing,
  collectDeviceToken,
  createPairing,
  generateDeviceCode,
  generateUserCode,
  hashDeviceCode,
  normalizeUserCode,
} from '@/lib/device-pairing';
import { legacyNameKey } from '@/lib/players';

const TEST_SECRET = 'test-secret-0123456789abcdef0123456789';
const NOW = 1_700_000_000_000;

let db: Client;
let alex: number;
let bob: number;
let ipCounter = 0;
/** A new IP per pairing, so tests do not share the per-IP rate limit. */
const ip = () => `10.0.0.${++ipCounter}`;

async function addUser(name: string): Promise<number> {
  const res = await db.execute({
    sql: `INSERT INTO users (username, username_key, email, password) VALUES (?, ?, ?, 'hash')`,
    args: [name, legacyNameKey(name), `${name.toLowerCase()}@test.com`],
  });
  return Number(res.lastInsertRowid);
}

async function maxRowid(): Promise<number> {
  const { rows } = await db.execute(`SELECT COALESCE(MAX(rowid), 0) AS n FROM devices`);
  return Number(rows[0].n);
}

/** Ids of the devices recorded after `rowid`. */
async function deviceIdsSince(rowid: number): Promise<string[]> {
  const { rows } = await db.execute({ sql: `SELECT id FROM devices WHERE rowid > ? ORDER BY rowid`, args: [rowid] });
  return rows.map((r) => String(r.id));
}

async function newPairing(now = NOW) {
  const result = await createPairing(db, ip(), now);
  if (!result.ok) throw new Error('rate limited');
  return result.pairing;
}

beforeAll(async () => {
  db = await freshDb();
  alex = await addUser('Alex');
  bob = await addUser('Bob');
});

beforeEach(async () => {
  vi.stubEnv('JWT_SECRET', TEST_SECRET);
  // Approval attempts are limited per user; start every test with a clean slate.
  await db.execute(`DELETE FROM rate_limits`);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('codes', () => {
  it('generates 6-character user codes without look-alikes', () => {
    expect(USER_CODE_ALPHABET).toHaveLength(32);
    expect(USER_CODE_ALPHABET).not.toMatch(/[01OI]/);
    for (let i = 0; i < 50; i++) {
      expect(generateUserCode()).toMatch(/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/);
    }
  });

  it('generates long random device codes and hashes them with SHA-256', () => {
    const a = generateDeviceCode();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(generateDeviceCode()).not.toBe(a);
    expect(hashDeviceCode('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('normalises typed user codes', () => {
    expect(normalizeUserCode(' abc-def ')).toBe('ABCDEF');
    expect(normalizeUserCode('ABC DE')).toBeNull();
    expect(normalizeUserCode('ABCDE0')).toBeNull();
    expect(normalizeUserCode('ABCDEFG')).toBeNull();
  });
});

describe('createPairing', () => {
  it('returns the codes and stores only a hash of the device code', async () => {
    const p = await newPairing();
    expect(p).toEqual({
      device_code: expect.any(String),
      user_code: expect.stringMatching(/^[A-Z2-9]{6}$/),
      verification_path: '/link',
      expires_in: 600,
      interval: 5,
    });
    const { rows } = await db.execute({
      sql: `SELECT * FROM device_pairings WHERE user_code = ?`,
      args: [p.user_code],
    });
    expect(rows[0]).toMatchObject({
      device_code_hash: hashDeviceCode(p.device_code),
      user_id: null,
      status: 'pending',
      created_at: NOW,
      expires_at: NOW + 600_000,
      last_polled_at: null,
    });
    const leaked = await db.execute({
      sql: `SELECT COUNT(*) AS n FROM device_pairings WHERE device_code_hash = ? OR user_code = ?`,
      args: [p.device_code, p.device_code],
    });
    expect(Number(leaked.rows[0].n)).toBe(0);
  });

  it('draws a new user code when the first one is taken', async () => {
    const taken = await newPairing();
    const codes = [taken.user_code, 'ZZZZZZ'];
    const result = await createPairing(db, ip(), NOW, () => codes.shift()!);
    expect(result).toMatchObject({ ok: true, pairing: { user_code: 'ZZZZZZ' } });
  });

  it('gives up after repeated user code collisions', async () => {
    const taken = await newPairing();
    await expect(createPairing(db, ip(), NOW, () => taken.user_code)).rejects.toThrow('UNIQUE');
  });

  it('rate-limits code creation per IP', async () => {
    const addr = ip();
    for (let i = 0; i < CODE_RATE_LIMIT; i++) {
      expect((await createPairing(db, addr, NOW)).ok).toBe(true);
    }
    expect(await createPairing(db, addr, NOW)).toEqual({ ok: false, retryAfter: expect.any(Number) });
    expect((await createPairing(db, ip(), NOW)).ok).toBe(true);
  });

  it('counts every IPv6 address of one /64 as one client', async () => {
    for (let i = 0; i < CODE_RATE_LIMIT; i++) {
      expect((await createPairing(db, `2001:db8:144:1::${(i + 1).toString(16)}`, NOW)).ok).toBe(true);
    }
    expect(await createPairing(db, '2001:db8:144:1:dead:beef:0:1', NOW)).toEqual({
      ok: false,
      retryAfter: expect.any(Number),
    });
    expect((await createPairing(db, '2001:db8:144:2::1', NOW)).ok).toBe(true);
    const { rows } = await db.execute(`SELECT key, count FROM rate_limits WHERE key LIKE 'device-code:ip:2001:%'`);
    expect(rows.map((r) => [r.key, Number(r.count)])).toEqual([
      ['device-code:ip:2001:db8:144:1::/64', CODE_RATE_LIMIT + 1],
      ['device-code:ip:2001:db8:144:2::/64', 1],
    ]);
  });

  it('counts a NAT64 address as its embedded IPv4 client', async () => {
    for (let i = 0; i < CODE_RATE_LIMIT; i++) {
      expect((await createPairing(db, '64:ff9b::192.0.2.151', NOW)).ok).toBe(true);
    }
    expect(await createPairing(db, '192.0.2.151', NOW)).toEqual({ ok: false, retryAfter: expect.any(Number) });
    expect((await createPairing(db, '64:ff9b::192.0.2.152', NOW)).ok).toBe(true);
    const { rows } = await db.execute(`SELECT key, count FROM rate_limits WHERE key LIKE 'device-code:ip:192.0.2.15%'`);
    expect(rows.map((r) => [r.key, Number(r.count)])).toEqual([
      ['device-code:ip:192.0.2.151', CODE_RATE_LIMIT + 1],
      ['device-code:ip:192.0.2.152', 1],
    ]);
  });

  it('puts callers whose IP is unknown in one generous site-wide bucket, and warns once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(SITE_CODE_RATE_LIMIT).toBeGreaterThan(CODE_RATE_LIMIT);
    for (let i = 0; i < SITE_CODE_RATE_LIMIT; i++) {
      expect((await createPairing(db, null, NOW)).ok).toBe(true);
    }
    expect(await createPairing(db, null, NOW)).toEqual({ ok: false, retryAfter: expect.any(Number) });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('TRUSTED_PROXY_HOPS');
    const { rows } = await db.execute(`SELECT key, count FROM rate_limits WHERE key LIKE 'device-code:%'`);
    expect(rows.map((r) => [r.key, Number(r.count)])).toEqual([['device-code:site', SITE_CODE_RATE_LIMIT + 1]]);
    // The site-wide bucket does not hold back callers whose IP is known.
    expect((await createPairing(db, ip(), NOW)).ok).toBe(true);
    // A new window opens the site-wide bucket again.
    expect((await createPairing(db, null, NOW + 10 * 60 * 1000)).ok).toBe(true);
  });

  it('deletes pairings that expired more than a day ago', async () => {
    const old = await newPairing(NOW - 2 * 24 * 3600_000);
    await newPairing();
    expect(await collectDeviceToken(db, old.device_code, NOW)).toEqual({ status: 'not_found' });
  });
});

describe('the pairing flow', () => {
  it('pends, approves and hands out a 180-day device token exactly once', async () => {
    const p = await newPairing();
    expect(await collectDeviceToken(db, p.device_code, NOW + 5_000)).toEqual({ status: 'pending' });

    expect(await approvePairing(db, alex, p.user_code.toLowerCase(), NOW + 10_000)).toEqual({ status: 'approved' });

    const first = await collectDeviceToken(db, p.device_code, NOW + 15_000);
    expect(first).toEqual({ status: 'ok', token: expect.any(String), username: 'Alex' });
    const claims = decodeJwt((first as { token: string }).token);
    expect(claims).toMatchObject({ userId: alex, username: 'Alex', email: 'alex@test.com', device: true });
    expect(claims.exp).toBe(Math.floor((NOW + 15_000) / 1000) + 180 * 86400);

    // The token is recorded as a device whose id is its jti (#109).
    const { rows } = await db.execute({
      sql: `SELECT user_id, created_at, expires_at FROM devices WHERE id = ?`,
      args: [String(claims.jti)],
    });
    expect(rows.map((r) => [Number(r.user_id), Number(r.created_at), Number(r.expires_at)])).toEqual([
      [alex, NOW + 15_000, NOW + 15_000 + 180 * 86400 * 1000],
    ]);

    expect(await collectDeviceToken(db, p.device_code, NOW + 20_000)).toEqual({ status: 'gone' });
  });

  it('gives the token to only one of two concurrent collects', async () => {
    const before = await maxRowid();
    const p = await newPairing();
    await approvePairing(db, alex, p.user_code, NOW);
    const results = await Promise.all([
      collectDeviceToken(db, p.device_code, NOW),
      collectDeviceToken(db, p.device_code, NOW),
    ]);
    // The poll-pacing update lets one through; the other is told to slow down.
    expect(results.map((r) => r.status).sort()).toEqual(['ok', 'slow_down']);
    // Only the winning poll's device is recorded.
    const ok = results.find((r) => r.status === 'ok') as { token: string };
    expect(await deviceIdsSince(before)).toEqual([decodeJwt(ok.token).jti]);
  });

  it('refuses a collect that loses the race after reading the row', async () => {
    const before = await maxRowid();
    const p = await newPairing();
    await approvePairing(db, alex, p.user_code, NOW);
    // Another poll collects between this poll's read and its update.
    const realExecute = db.execute.bind(db);
    let calls = 0;
    vi.spyOn(db, 'execute').mockImplementation(async (stmt) => {
      const res = await realExecute(stmt as Parameters<typeof realExecute>[0]);
      if (++calls === 1) await realExecute(`UPDATE device_pairings SET status = 'collected'`);
      return res;
    });
    expect(await collectDeviceToken(db, p.device_code, NOW)).toEqual({ status: 'gone' });
    vi.restoreAllMocks();
    expect(await deviceIdsSince(before)).toEqual([]);
  });

  it('answers a poll faster than the interval with slow_down (#110)', async () => {
    const p = await newPairing();
    expect(await collectDeviceToken(db, p.device_code, NOW)).toEqual({ status: 'pending' });
    // Too soon, even once approved: nothing changes, not even the poll time.
    expect(await collectDeviceToken(db, p.device_code, NOW + 1_000)).toEqual({ status: 'slow_down' });
    await approvePairing(db, alex, p.user_code, NOW + 1_000);
    expect(await collectDeviceToken(db, p.device_code, NOW + PAIRING_MIN_POLL_GAP_MS - 1)).toEqual({
      status: 'slow_down',
    });
    const { rows } = await db.execute({
      sql: `SELECT status, last_polled_at FROM device_pairings WHERE user_code = ?`,
      args: [p.user_code],
    });
    expect(rows.map((r) => [r.status, Number(r.last_polled_at)])).toEqual([['approved', NOW]]);
    // The gap is the interval less one second of grace for network jitter.
    expect(PAIRING_MIN_POLL_GAP_MS).toBe(4_000);
    const got = await collectDeviceToken(db, p.device_code, NOW + PAIRING_MIN_POLL_GAP_MS);
    expect(got).toMatchObject({ status: 'ok', username: 'Alex' });
    // A collected or expired pairing is gone however fast it is polled.
    expect(await collectDeviceToken(db, p.device_code, NOW + PAIRING_MIN_POLL_GAP_MS)).toEqual({ status: 'gone' });
  });

  it('measures the gap from the last accepted poll, not from refused ones', async () => {
    const p = await newPairing();
    expect(await collectDeviceToken(db, p.device_code, NOW)).toEqual({ status: 'pending' });
    expect(await collectDeviceToken(db, p.device_code, NOW + 3_000)).toEqual({ status: 'slow_down' });
    expect(await collectDeviceToken(db, p.device_code, NOW + 5_000)).toEqual({ status: 'pending' });
    expect(await collectDeviceToken(db, p.device_code, NOW + 10_000)).toEqual({ status: 'pending' });
  });

  it('reports an unknown device code', async () => {
    expect(await collectDeviceToken(db, 'no-such-code', NOW)).toEqual({ status: 'not_found' });
  });

  it('expires a pending pairing for both approve and collect', async () => {
    const p = await newPairing();
    const later = NOW + 600_000;
    expect(await approvePairing(db, alex, p.user_code, later)).toEqual({ status: 'not_found' });
    expect(await collectDeviceToken(db, p.device_code, later)).toEqual({ status: 'gone' });
  });

  it('expires an approved pairing that was not collected in time', async () => {
    const p = await newPairing();
    await approvePairing(db, alex, p.user_code, NOW);
    expect(await collectDeviceToken(db, p.device_code, NOW + 600_000)).toEqual({ status: 'gone' });
  });

  it('refuses an unknown or malformed user code', async () => {
    expect(await approvePairing(db, alex, 'ZZZZZY', NOW)).toEqual({ status: 'not_found' });
    expect(await approvePairing(db, alex, 'nope', NOW)).toEqual({ status: 'not_found' });
  });

  it('refuses to reuse a code that was already approved, keeping the first user', async () => {
    const p = await newPairing();
    await approvePairing(db, alex, p.user_code, NOW);
    expect(await approvePairing(db, bob, p.user_code, NOW)).toEqual({ status: 'already_used' });
    expect(await approvePairing(db, alex, p.user_code, NOW)).toEqual({ status: 'already_used' });
    const got = await collectDeviceToken(db, p.device_code, NOW);
    expect(got).toMatchObject({ status: 'ok', username: 'Alex' });
    // Collected codes stay used.
    expect(await approvePairing(db, bob, p.user_code, NOW)).toEqual({ status: 'already_used' });
  });

  it('rate-limits approval attempts per user, wrong ones included', async () => {
    const p = await newPairing();
    for (let i = 0; i < APPROVE_RATE_LIMIT; i++) {
      expect(await approvePairing(db, bob, 'ZZZZZY', NOW)).toEqual({ status: 'not_found' });
    }
    expect(await approvePairing(db, bob, p.user_code, NOW)).toEqual({
      status: 'rate_limited',
      retryAfter: expect.any(Number),
    });
    // Another user is not affected.
    expect(await approvePairing(db, alex, p.user_code, NOW)).toEqual({ status: 'approved' });
  });
});
