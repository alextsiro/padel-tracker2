import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { Client } from '@libsql/client';
import { freshDb } from '../helpers';
import { GET as listDevices } from '@/app/api/devices/route';
import { DELETE as revokeDevice } from '@/app/api/devices/[id]/route';
import { GET as me } from '@/app/api/me/route';
import { GET as watchSummary } from '@/app/api/watch/summary/route';
import { signToken } from '@/lib/auth';
import { approvePairing, collectDeviceToken, createPairing } from '@/lib/device-pairing';
import { legacyNameKey } from '@/lib/players';

const TEST_SECRET = 'test-secret-0123456789abcdef0123456789';

let db: Client;
const ids: Record<string, number> = {};
const web: Record<string, string> = {};
let ipCounter = 0;

async function addUser(name: string): Promise<number> {
  const res = await db.execute({
    sql: `INSERT INTO users (username, username_key, email, password) VALUES (?, ?, ?, 'hash')`,
    args: [name, legacyNameKey(name), `${name.toLowerCase()}@test.com`],
  });
  return Number(res.lastInsertRowid);
}

async function pair(userId: number): Promise<string> {
  const created = await createPairing(db, `10.8.0.${++ipCounter}`);
  if (!created.ok) throw new Error('rate limited');
  await approvePairing(db, userId, created.pairing.user_code);
  const got = await collectDeviceToken(db, created.pairing.device_code);
  if (got.status !== 'ok') throw new Error(got.status);
  return got.token;
}

const auth = (token: string) => ({ authorization: `Bearer ${token}` });
const get = (path: string, token?: string) =>
  new NextRequest(`http://test${path}`, { headers: token ? auth(token) : {} });
const del = (id: string, token?: string) =>
  revokeDevice(new NextRequest(`http://test/api/devices/${id}`, { method: 'DELETE', headers: token ? auth(token) : {} }), {
    params: Promise.resolve({ id }),
  });

async function deviceIds(token: string): Promise<string[]> {
  const res = await listDevices(get('/api/devices', token));
  expect(res.status).toBe(200);
  return (await res.json()).devices.map((d: { id: string }) => d.id);
}

beforeAll(async () => {
  db = await freshDb();
  for (const name of ['Alex', 'Bob']) ids[name] = await addUser(name);
});

beforeEach(async () => {
  vi.stubEnv('JWT_SECRET', TEST_SECRET);
  await db.execute(`DELETE FROM devices`);
  await db.execute(`DELETE FROM rate_limits`);
  for (const name of ['Alex', 'Bob']) {
    web[name] = await signToken({ userId: ids[name], username: name, email: `${name.toLowerCase()}@test.com` });
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('GET /api/devices', () => {
  it("lists the caller's devices only", async () => {
    await pair(ids.Alex);
    await pair(ids.Bob);
    const res = await listDevices(get('/api/devices', web.Alex));
    expect(res.status).toBe(200);
    const { devices } = await res.json();
    expect(devices).toEqual([
      {
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        created_at: expect.any(String),
        expires_at: expect.any(String),
        last_seen_at: null,
      },
    ]);
    expect(await deviceIds(web.Bob)).toHaveLength(1);
    expect(await deviceIds(web.Bob)).not.toEqual(devices.map((d: { id: string }) => d.id));
  });

  it('requires a session and refuses device tokens', async () => {
    expect((await listDevices(get('/api/devices'))).status).toBe(401);
    const res = await listDevices(get('/api/devices', await pair(ids.Alex)));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'Manage devices from a web session' });
  });

  it('returns 500 JSON when the database fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(db, 'execute').mockRejectedValue(new Error('db down'));
    const res = await listDevices(get('/api/devices', web.Alex));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal server error' });
  });
});

describe('DELETE /api/devices/[id]', () => {
  it('revokes one device: its token gets 401, other devices and web sessions keep working', async () => {
    const lost = await pair(ids.Alex);
    const [lostId] = await deviceIds(web.Alex);
    const kept = await pair(ids.Alex);

    const res = await del(lostId, web.Alex);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ message: 'Device revoked', id: lostId });

    const lostMe = await me(get('/api/me', lost));
    expect(lostMe.status).toBe(401);
    expect(await lostMe.json()).toEqual({ error: 'Invalid token' });
    expect((await watchSummary(get('/api/watch/summary', lost))).status).toBe(401);

    for (const token of [kept, web.Alex]) {
      const ok = await me(get('/api/me', token));
      expect(ok.status).toBe(200);
      expect((await ok.json()).user).toMatchObject({ userId: ids.Alex });
      expect((await watchSummary(get('/api/watch/summary', token))).status).toBe(200);
    }
    expect(await deviceIds(web.Alex)).toHaveLength(1);
    expect((await del(lostId, web.Alex)).status).toBe(404);
  });

  it("returns 404 for another user's device and leaves it working", async () => {
    const bobs = await pair(ids.Bob);
    const [bobsId] = await deviceIds(web.Bob);
    const res = await del(bobsId, web.Alex);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Device not found' });
    expect((await me(get('/api/me', bobs))).status).toBe(200);
    expect(await deviceIds(web.Bob)).toEqual([bobsId]);
  });

  it('requires a session and refuses device tokens', async () => {
    const token = await pair(ids.Alex);
    const [id] = await deviceIds(web.Alex);
    expect((await del(id)).status).toBe(401);
    const res = await del(id, token);
    expect(res.status).toBe(403);
    expect(await deviceIds(web.Alex)).toEqual([id]);
  });

  it('returns 500 JSON when the database fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(db, 'execute').mockRejectedValue(new Error('db down'));
    const res = await del('some-id', web.Alex);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal server error' });
  });
});

describe('GET /api/me with device tokens', () => {
  it('keeps returning user null for an invalid web token', async () => {
    const res = await me(get('/api/me', 'not-a-token'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ user: null });
  });

  it('returns 500 when the device check fails', async () => {
    const token = await pair(ids.Alex);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(db, 'execute').mockRejectedValue(new Error('db down'));
    expect((await me(get('/api/me', token))).status).toBe(500);
  });
});
