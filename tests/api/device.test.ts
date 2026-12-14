import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { Client } from '@libsql/client';
import { freshDb } from '../helpers';
import { POST as createCode } from '@/app/api/device/code/route';
import { POST as approve } from '@/app/api/device/approve/route';
import { POST as collect } from '@/app/api/device/token/route';
import { GET as me } from '@/app/api/me/route';
import { GET as listMatches, POST as recordMatch } from '@/app/api/matches/route';
import { signToken } from '@/lib/auth';
import {
  CODE_RATE_LIMIT,
  APPROVE_RATE_LIMIT,
  PAIRING_MIN_POLL_GAP_MS,
  SITE_CODE_RATE_LIMIT,
} from '@/lib/device-pairing';
import { legacyNameKey } from '@/lib/players';

const TEST_SECRET = 'test-secret-0123456789abcdef0123456789';

let db: Client;
const ids: Record<string, number> = {};
let webToken: string;
let ipCounter = 0;

async function addUser(name: string): Promise<number> {
  const res = await db.execute({
    sql: `INSERT INTO users (username, username_key, email, password) VALUES (?, ?, ?, 'hash')`,
    args: [name, legacyNameKey(name), `${name.toLowerCase()}@test.com`],
  });
  return Number(res.lastInsertRowid);
}

function post(path: string, body: unknown, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(`http://test${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

/** Moves the clock the handlers read forward by `ms`. */
function laterBy(ms: number): void {
  const now = Date.now() + ms;
  vi.spyOn(Date, 'now').mockReturnValue(now);
}

/** POST /api/device/code from a new IP, so tests do not share its rate limit. */
async function startPairing(): Promise<{ device_code: string; user_code: string }> {
  const res = await createCode(post('/api/device/code', '', { 'x-forwarded-for': `10.1.0.${++ipCounter}` }));
  expect(res.status).toBe(200);
  return res.json();
}

beforeAll(async () => {
  db = await freshDb();
  for (const name of ['Alex', 'Bob', 'Cara', 'Dana']) ids[name] = await addUser(name);
});

beforeEach(async () => {
  vi.stubEnv('JWT_SECRET', TEST_SECRET);
  webToken = await signToken({ userId: ids.Alex, username: 'Alex', email: 'alex@test.com' });
  await db.execute(`DELETE FROM rate_limits`);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('device pairing API', () => {
  it('runs the whole flow, and the device token works on /api/me and /api/matches', async () => {
    const res = await createCode(post('/api/device/code', '', { 'x-forwarded-for': '10.2.0.1' }));
    expect(res.status).toBe(200);
    const pairing = await res.json();
    expect(pairing).toEqual({
      device_code: expect.any(String),
      user_code: expect.stringMatching(/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/),
      verification_path: '/link',
      expires_in: 600,
      interval: 5,
    });

    const pending = await collect(post('/api/device/token', { device_code: pairing.device_code }));
    expect(pending.status).toBe(428);
    expect(await pending.json()).toEqual({ error: 'authorization_pending' });

    const approved = await approve(post('/api/device/approve', { user_code: pairing.user_code }, bearer(webToken)));
    expect(approved.status).toBe(200);
    expect(await approved.json()).toEqual({ message: 'Device approved' });

    // The watch waits `interval` seconds before polling again.
    laterBy(PAIRING_MIN_POLL_GAP_MS);
    const got = await collect(post('/api/device/token', { device_code: pairing.device_code }));
    expect(got.status).toBe(200);
    const { token, username } = await got.json();
    expect(username).toBe('Alex');

    const again = await collect(post('/api/device/token', { device_code: pairing.device_code }));
    expect(again.status).toBe(410);
    expect(await again.json()).toEqual({ error: 'expired_token' });

    const meRes = await me(new NextRequest('http://test/api/me', { headers: bearer(token) }));
    expect(await meRes.json()).toEqual({ user: { userId: ids.Alex, username: 'Alex', email: 'alex@test.com' } });

    const match = await recordMatch(
      post(
        '/api/matches',
        {
          team1_player1: { userId: ids.Alex },
          team1_player2: { userId: ids.Bob },
          team2_player1: { userId: ids.Cara },
          team2_player2: { userId: ids.Dana },
          team1_sets: 2,
          team2_sets: 0,
        },
        bearer(token)
      )
    );
    expect(match.status).toBe(201);
    const list = await listMatches(new NextRequest('http://test/api/matches', { headers: bearer(token) }));
    const { matches } = await list.json();
    expect(matches[0]).toMatchObject({ recorded_by: 'Alex' });
  });

  it('returns 410 for an expired pairing and 404 when approving it', async () => {
    const p = await startPairing();
    await db.execute({ sql: `UPDATE device_pairings SET expires_at = 0 WHERE user_code = ?`, args: [p.user_code] });
    const res = await collect(post('/api/device/token', { device_code: p.device_code }));
    expect(res.status).toBe(410);
    const ap = await approve(post('/api/device/approve', { user_code: p.user_code }, bearer(webToken)));
    expect(ap.status).toBe(404);
    expect(await ap.json()).toEqual({ error: 'Unknown or expired code' });
  });

  it('returns 404 for an unknown device code or user code', async () => {
    const res = await collect(post('/api/device/token', { device_code: 'unknown' }));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'unknown_device_code' });
    const ap = await approve(post('/api/device/approve', { user_code: 'ZZZZZY' }, bearer(webToken)));
    expect(ap.status).toBe(404);
  });

  it('requires a session to approve', async () => {
    const p = await startPairing();
    const res = await approve(post('/api/device/approve', { user_code: p.user_code }));
    expect(res.status).toBe(401);
    const pending = await collect(post('/api/device/token', { device_code: p.device_code }));
    expect(pending.status).toBe(428);
  });

  it('refuses approval with a device token', async () => {
    const first = await startPairing();
    await approve(post('/api/device/approve', { user_code: first.user_code }, bearer(webToken)));
    const { token } = await (await collect(post('/api/device/token', { device_code: first.device_code }))).json();

    const second = await startPairing();
    const res = await approve(post('/api/device/approve', { user_code: second.user_code }, bearer(token)));
    expect(res.status).toBe(403);
  });

  it('returns 409 when a code is approved again', async () => {
    const p = await startPairing();
    await approve(post('/api/device/approve', { user_code: p.user_code }, bearer(webToken)));
    const bobToken = await signToken({ userId: ids.Bob, username: 'Bob', email: 'bob@test.com' });
    const res = await approve(post('/api/device/approve', { user_code: p.user_code }, bearer(bobToken)));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'Code already used' });
    const got = await collect(post('/api/device/token', { device_code: p.device_code }));
    expect(await got.json()).toMatchObject({ username: 'Alex' });
  });

  it('rejects invalid bodies with 400', async () => {
    for (const body of ['not json', 'null', '[]']) {
      expect((await approve(post('/api/device/approve', body, bearer(webToken)))).status).toBe(400);
      expect((await collect(post('/api/device/token', body))).status).toBe(400);
    }
    const ap = await approve(post('/api/device/approve', { user_code: 123 }, bearer(webToken)));
    expect(await ap.json()).toEqual({ error: 'user_code is required' });
    const tok = await collect(post('/api/device/token', {}));
    expect(await tok.json()).toEqual({ error: 'device_code is required' });
  });

  it('rate-limits code creation per IP with 429 and Retry-After', async () => {
    const headers = { 'x-forwarded-for': '192.0.2.50' };
    for (let i = 0; i < CODE_RATE_LIMIT; i++) {
      expect((await createCode(post('/api/device/code', '', headers))).status).toBe(200);
    }
    const res = await createCode(post('/api/device/code', '', headers));
    expect(res.status).toBe(429);
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(await res.json()).toEqual({ error: 'Too many requests' });
  });

  it('keys the code limit on the proxy-appended entry, not a spoofed left-most one (#110)', async () => {
    vi.stubEnv('TRUSTED_PROXY_HOPS', '1');
    for (let i = 0; i < CODE_RATE_LIMIT; i++) {
      // A different forged entry each time; the proxy appended the real peer.
      const headers = { 'x-forwarded-for': `198.51.100.${i}, 192.0.2.60` };
      expect((await createCode(post('/api/device/code', '', headers))).status).toBe(200);
    }
    const res = await createCode(post('/api/device/code', '', { 'x-forwarded-for': '203.0.113.99, 192.0.2.60' }));
    expect(res.status).toBe(429);
    const { rows } = await db.execute(`SELECT key, count FROM rate_limits WHERE key LIKE 'device-code:%'`);
    expect(rows.map((r) => [r.key, Number(r.count)])).toEqual([['device-code:ip:192.0.2.60', CODE_RATE_LIMIT + 1]]);
  });

  it('keys the code limit on the IPv6 /64, not the full address (#144)', async () => {
    for (let i = 0; i < CODE_RATE_LIMIT; i++) {
      const headers = { 'x-forwarded-for': `2001:db8:5:7::${(i + 1).toString(16)}` };
      expect((await createCode(post('/api/device/code', '', headers))).status).toBe(200);
    }
    const sameNet = await createCode(post('/api/device/code', '', { 'x-forwarded-for': '[2001:db8:5:7:abcd::9]:443' }));
    expect(sameNet.status).toBe(429);
    const otherNet = await createCode(post('/api/device/code', '', { 'x-forwarded-for': '2001:db8:5:8::1' }));
    expect(otherNet.status).toBe(200);
  });

  it('does not lock everyone out when no client IP is known, but caps codes site-wide (#144)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (let i = 0; i < CODE_RATE_LIMIT + 2; i++) {
      expect((await createCode(post('/api/device/code', ''))).status).toBe(200);
    }
    vi.stubEnv('TRUSTED_PROXY_HOPS', '0');
    for (let i = CODE_RATE_LIMIT + 2; i < SITE_CODE_RATE_LIMIT; i++) {
      expect((await createCode(post('/api/device/code', '', { 'x-forwarded-for': '192.0.2.70' }))).status).toBe(200);
    }
    const capped = await createCode(post('/api/device/code', ''));
    expect(capped.status).toBe(429);
    expect(Number(capped.headers.get('retry-after'))).toBeGreaterThan(0);
    vi.stubEnv('TRUSTED_PROXY_HOPS', '1');
    expect((await createCode(post('/api/device/code', '', { 'x-forwarded-for': '192.0.2.70' }))).status).toBe(200);
  });

  it('answers a poll faster than interval with 400 slow_down (#110)', async () => {
    const p = await startPairing();
    const first = await collect(post('/api/device/token', { device_code: p.device_code }));
    expect(first.status).toBe(428);
    const fast = await collect(post('/api/device/token', { device_code: p.device_code }));
    expect(fast.status).toBe(400);
    expect(await fast.json()).toEqual({ error: 'slow_down' });
    laterBy(PAIRING_MIN_POLL_GAP_MS);
    const paced = await collect(post('/api/device/token', { device_code: p.device_code }));
    expect(paced.status).toBe(428);
  });

  it('rate-limits approval attempts per user with 429', async () => {
    for (let i = 0; i < APPROVE_RATE_LIMIT; i++) {
      await approve(post('/api/device/approve', { user_code: 'ZZZZZY' }, bearer(webToken)));
    }
    const res = await approve(post('/api/device/approve', { user_code: 'ZZZZZY' }, bearer(webToken)));
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toMatch(/^\d+$/);
  });

  it('returns 500 JSON when the database fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(db, 'batch').mockRejectedValue(new Error('db down'));
    vi.spyOn(db, 'execute').mockRejectedValue(new Error('db down'));
    for (const res of [
      await createCode(post('/api/device/code', '')),
      await approve(post('/api/device/approve', { user_code: 'ABCDEF' }, bearer(webToken))),
      await collect(post('/api/device/token', { device_code: 'x' })),
    ]) {
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: 'Internal server error' });
    }
  });
});
