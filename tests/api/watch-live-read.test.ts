import { randomUUID } from 'crypto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { Client } from '@libsql/client';
import { freshDb } from '../helpers';
import { GET as listLive } from '@/app/api/watch/live/route';
import { GET as readLive } from '@/app/api/watch/live/[id]/route';
import { DEVICE_TOKEN_LIFETIME_MS, signDeviceToken, signToken } from '@/lib/auth';
import { hasActiveDevice } from '@/lib/devices';
import { getWatchLiveMatch, listWatchLiveMatches, parseLiveMatchId } from '@/lib/live-match-read';
import { deleteLiveMatch, LIVE_MATCH_STALE_MS, upsertLiveMatch, type LiveMatchPlayers } from '@/lib/live-matches';
import { legacyNameKey } from '@/lib/players';
import { WATCH_NAME_LENGTH } from '@/lib/stats';

const TEST_SECRET = 'test-secret-0123456789abcdef0123456789';
const LONG = 'L'.repeat(40);

let db: Client;
const ids: Record<string, number> = {};
let keyCounter = 0;

const STATE = {
  points: ['40', 'AD'],
  games: [3, 2],
  sets: [1, 0],
  server: 2,
  tieBreak: false,
  finished: false,
};

async function addUser(name: string, guest = false): Promise<number> {
  const res = await db.execute({
    sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, 'hash', ?)`,
    args: [name, legacyNameKey(name), `${name.toLowerCase()}@test.com`, guest ? 1 : 0],
  });
  return Number(res.lastInsertRowid);
}

/** Records a linked watch for `user` and returns its device token. */
async function linkWatch(user: string, expiresAt = Date.now() + DEVICE_TOKEN_LIFETIME_MS): Promise<string> {
  const jti = randomUUID();
  await db.execute({
    sql: `INSERT INTO devices (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`,
    args: [jti, ids[user], Date.now(), expiresAt],
  });
  return signDeviceToken({ userId: ids[user], username: user, email: `${user.toLowerCase()}@test.com` }, { jti });
}

/** A 7-day web session token for `user`. */
function webToken(user: string): Promise<string> {
  return signToken({ userId: ids[user], username: user, email: `${user.toLowerCase()}@test.com` });
}

/** Alex scores with Bob against Cara and the guest "Gus" (by name). */
function defaultPlayers(): LiveMatchPlayers {
  return { partner: { userId: ids.Bob }, opponent1: { userId: ids.Cara }, opponent2: { guestName: 'Gus' } };
}

async function startMatch(
  scorer = 'Alex',
  players: LiveMatchPlayers = defaultPlayers(),
  now = Date.now(),
  state: unknown = STATE
): Promise<{ id: number; key: string }> {
  const key = `key-${++keyCounter}`;
  const id = await upsertLiveMatch(db, { scorerId: ids[scorer], clientKey: key, players, state }, now);
  return { id, key };
}

const auth = (token?: string) => (token ? { authorization: `Bearer ${token}` } : undefined);
const list = (token?: string) => listLive(new NextRequest('http://test/api/watch/live', { headers: auth(token) }));
const read = (id: string | number, token?: string) =>
  readLive(new NextRequest(`http://test/api/watch/live/${id}`, { headers: auth(token) }), {
    params: Promise.resolve({ id: String(id) }),
  });

beforeAll(async () => {
  db = await freshDb();
  for (const name of ['Alex', 'Bob', 'Cara', 'Eve', 'Nowatch', LONG]) ids[name] = await addUser(name);
  ids.Gus = await addUser('Gus', true);
});

beforeEach(async () => {
  vi.stubEnv('JWT_SECRET', TEST_SECRET);
  await db.execute(`DELETE FROM live_matches`);
  await db.execute(`DELETE FROM devices`);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('GET /api/watch/live', () => {
  it('returns 401 without a token', async () => {
    const res = await list();
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
  });

  it('lists the match for the partner and an opponent with a linked watch', async () => {
    const { id } = await startMatch();
    for (const user of ['Bob', 'Cara']) {
      const res = await list(await linkWatch(user));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ matches: [{ id, scorer: 'Alex' }] });
    }
  });

  it('lists the match for a web session of a user who has a linked watch', async () => {
    const { id } = await startMatch();
    await linkWatch('Bob');
    expect(await (await list(await webToken('Bob'))).json()).toEqual({ matches: [{ id, scorer: 'Alex' }] });
  });

  it('lists nothing for the scorer, a stranger or a guest', async () => {
    await startMatch();
    for (const user of ['Alex', 'Eve', 'Gus']) {
      const res = await list(await linkWatch(user));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ matches: [] });
    }
  });

  it('lists nothing for a user without a linked watch', async () => {
    await startMatch('Alex', { ...defaultPlayers(), partner: { userId: ids.Nowatch } });
    expect(await (await list(await webToken('Nowatch'))).json()).toEqual({ matches: [] });
  });

  it('lists nothing when the only linked watch has expired', async () => {
    await startMatch();
    await linkWatch('Bob', Date.now() - 1000);
    expect(await (await list(await webToken('Bob'))).json()).toEqual({ matches: [] });
  });

  it('drops a stale match and an ended match', async () => {
    await startMatch('Alex', defaultPlayers(), Date.now() - LIVE_MATCH_STALE_MS - 1000);
    const ended = await startMatch();
    await deleteLiveMatch(db, ids.Alex, ended.key);
    expect(await (await list(await linkWatch('Bob'))).json()).toEqual({ matches: [] });
  });

  it('lists at most three, newest first, with watch-length scorer names, under 2 KB', async () => {
    const now = Date.now();
    const players: LiveMatchPlayers = {
      partner: { userId: ids.Bob },
      opponent1: { userId: ids.Cara },
      opponent2: { userId: ids.Eve },
    };
    const oldest = await startMatch(LONG, players, now - 4000);
    const second = await startMatch(LONG, players, now - 3000);
    const third = await startMatch('Alex', players, now - 2000);
    const newest = await startMatch(LONG, players, now - 1000);
    const res = await list(await linkWatch('Eve'));
    const text = await res.text();
    expect(Buffer.byteLength(text, 'utf8')).toBeLessThan(2048);
    const short = `${'L'.repeat(WATCH_NAME_LENGTH - 1)}…`;
    expect(JSON.parse(text)).toEqual({
      matches: [
        { id: newest.id, scorer: short },
        { id: third.id, scorer: 'Alex' },
        { id: second.id, scorer: short },
      ],
    });
    expect(JSON.parse(text).matches.map((m: { id: number }) => m.id)).not.toContain(oldest.id);
  });

  it('does not change a live match', async () => {
    const { id } = await startMatch('Alex', defaultPlayers(), Date.now() - LIVE_MATCH_STALE_MS - 1000);
    await list(await linkWatch('Bob'));
    const { rows } = await db.execute({ sql: `SELECT COUNT(*) AS n FROM live_matches WHERE id = ?`, args: [id] });
    expect(Number(rows[0].n)).toBe(1);
  });
});

describe('GET /api/watch/live/{id}', () => {
  it('returns 401 without a token', async () => {
    const { id } = await startMatch();
    const res = await read(id);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
  });

  it('gives the partner the score as team 1', async () => {
    const { id } = await startMatch();
    const res = await read(id, await linkWatch('Bob'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      myTeam: 1,
      names: [
        ['Alex', 'Bob'],
        ['Cara', 'Gus'],
      ],
      ...STATE,
      updatedAt: expect.any(Number),
    });
  });

  it('gives an opponent the score as team 2, also from a web session', async () => {
    const { id } = await startMatch();
    const body = await (await read(id, await webToken('Cara'))).json();
    expect(body.myTeam).toBe(2);
    expect(body.points).toEqual(['40', 'AD']);
  });

  it('returns the same 404 to the scorer, a stranger and a guest', async () => {
    const { id } = await startMatch();
    for (const user of ['Alex', 'Eve', 'Gus']) {
      const res = await read(id, await linkWatch(user));
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: 'Live match not found' });
    }
  });

  it('returns the same 404 for a missing, stale or ended match', async () => {
    const stale = await startMatch('Alex', defaultPlayers(), Date.now() - LIVE_MATCH_STALE_MS - 1000);
    const ended = await startMatch();
    await deleteLiveMatch(db, ids.Alex, ended.key);
    const token = await linkWatch('Bob');
    for (const id of [stale.id, ended.id, 999999]) {
      const res = await read(id, token);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: 'Live match not found' });
    }
  });

  it('returns 400 for a malformed id', async () => {
    const token = await linkWatch('Bob');
    for (const id of ['abc', '0', '-1', '01', '1.5', '+1', '99999999999999999999']) {
      const res = await read(id, token);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'Invalid live match id' });
    }
  });

  it('keeps the response under 2 KB with the longest names', async () => {
    const longGuest = 'G'.repeat(40);
    const { id } = await startMatch(LONG, {
      partner: { userId: ids.Bob },
      opponent1: { guestName: longGuest },
      opponent2: { guestName: `${longGuest}2` },
    });
    const res = await read(id, await linkWatch('Bob'));
    const text = await res.text();
    expect(Buffer.byteLength(text, 'utf8')).toBeLessThan(2048);
    const { names } = JSON.parse(text);
    for (const name of names.flat()) expect([...name].length).toBeLessThanOrEqual(WATCH_NAME_LENGTH);
    expect(names[0][0]).toBe(`${'L'.repeat(WATCH_NAME_LENGTH - 1)}…`);
  });
});

describe('lib/live-match-read', () => {
  it('parses positive whole-number ids only', () => {
    expect(parseLiveMatchId('42')).toBe(42);
    expect(parseLiveMatchId('')).toBeNull();
    expect(parseLiveMatchId('9007199254740993')).toBeNull();
  });

  it('returns null score fields when the stored state is not an object', async () => {
    const { id } = await startMatch('Alex', defaultPlayers(), Date.now(), null);
    const match = await getWatchLiveMatch(db, id, ids.Bob);
    expect(match).toMatchObject({
      myTeam: 1,
      points: null,
      games: null,
      sets: null,
      server: null,
      tieBreak: null,
      finished: null,
    });
  });

  it('drops unknown state fields', async () => {
    const { id } = await startMatch('Alex', defaultPlayers(), Date.now(), { ...STATE, extra: 'x' });
    expect(await getWatchLiveMatch(db, id, ids.Bob)).not.toHaveProperty('extra');
  });

  it('checks devices against the given time', async () => {
    const now = Date.now();
    await linkWatch('Bob', now + 1000);
    expect(await hasActiveDevice(db, ids.Bob, now)).toBe(true);
    expect(await hasActiveDevice(db, ids.Bob, now + 1000)).toBe(false);
    await startMatch();
    expect(await listWatchLiveMatches(db, ids.Bob, now + 1000)).toEqual([]);
  });
});
