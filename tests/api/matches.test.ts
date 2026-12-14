import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { Client } from '@libsql/client';
import { freshDb } from '../helpers';
import { GET, POST } from '@/app/api/matches/route';
import { signToken } from '@/lib/auth';
import { guestEmailFor, legacyNameKey } from '@/lib/players';

const TEST_SECRET = 'test-secret-0123456789abcdef0123456789';

let db: Client;
let token: string;
const ids: Record<string, number> = {};

async function addUser(name: string): Promise<number> {
  const res = await db.execute({
    sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, 'hash', 0)`,
    args: [name, legacyNameKey(name), `${name.toLowerCase()}@test.com`],
  });
  return Number(res.lastInsertRowid);
}

async function count(table: 'matches' | 'match_players' | 'users'): Promise<number> {
  const { rows } = await db.execute(`SELECT COUNT(*) AS n FROM ${table}`);
  return Number(rows[0].n);
}

beforeAll(async () => {
  db = await freshDb();
  for (const name of ['Alex', 'Bob', 'Cara', 'Dana']) ids[name] = await addUser(name);
});

beforeEach(async () => {
  vi.stubEnv('JWT_SECRET', TEST_SECRET);
  token = await signToken({ userId: ids.Alex, username: 'Alex', email: 'alex@test.com' });
  await db.batch(['DELETE FROM match_players', 'DELETE FROM matches'], 'write');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function post(body: unknown, auth: string | null = token): NextRequest {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (auth) headers.authorization = `Bearer ${auth}`;
  return new NextRequest('http://test/api/matches', {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function postWithKey(payload: unknown, key: string, auth: string = token): NextRequest {
  return new NextRequest('http://test/api/matches', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${auth}`, 'idempotency-key': key },
    body: JSON.stringify(payload),
  });
}

function get(auth: string | null = token, query = ''): NextRequest {
  return new NextRequest(`http://test/api/matches${query}`, {
    headers: auth ? { authorization: `Bearer ${auth}` } : {},
  });
}

function body(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    team1_player1: { userId: ids.Alex },
    team1_player2: { userId: ids.Bob },
    team2_player1: { userId: ids.Cara },
    team2_player2: { username: 'Dana' },
    team1_sets: 2,
    team2_sets: 1,
    ...overrides,
  };
}

describe('POST /api/matches', () => {
  it('records a match and returns 201 with the resolved players', async () => {
    const res = await POST(post(body()));
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json).toEqual({
      message: 'Match recorded',
      matchId: expect.any(Number),
      players: [
        { id: ids.Alex, username: 'Alex' },
        { id: ids.Bob, username: 'Bob' },
        { id: ids.Cara, username: 'Cara' },
        { id: ids.Dana, username: 'Dana' },
      ],
    });
    expect(await count('matches')).toBe(1);
    const links = await db.execute({
      sql: 'SELECT COUNT(*) AS n FROM match_players WHERE match_id = ?',
      args: [json.matchId],
    });
    expect(Number(links.rows[0].n)).toBe(4);
  });

  it('accepts players by name, plain string guest names and the auth_token cookie', async () => {
    const req = new NextRequest('http://test/api/matches', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: `auth_token=${token}` },
      body: JSON.stringify(body({ team1_player1: { username: 'alex' }, team2_player2: 'Guest One' })),
    });
    const res = await POST(req);
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.players[0]).toEqual({ id: ids.Alex, username: 'Alex' });
    expect(json.players[3].username).toBe('Guest One');
  });

  it('returns 401 without a session', async () => {
    const res = await POST(post(body(), null));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
  });

  it('returns 401 for an invalid token', async () => {
    const res = await POST(post(body(), 'not-a-token'));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Invalid token' });
  });

  it('returns 400 for a body that is not JSON', async () => {
    const res = await POST(post('{not json'));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Invalid JSON body' });
  });

  it.each([
    [{ team2_player2: undefined }, 'All four players are required'],
    [{ team1_sets: undefined }, 'Sets are required'],
    [{ team1_sets: 'two' }, 'Sets must be valid numbers'],
    [{ team2_sets: -1 }, 'Sets must be non-negative integers'],
    [{ team1_sets: 1.5 }, 'Sets must be non-negative integers'],
    [{ team1_sets: 21 }, 'Sets must be at most 20'],
    [{ team2_player1: 'A' }, 'Player name must be at least 2 characters'],
    [{ team2_player1: {} }, 'Player must include userId or username'],
  ])('returns 400 for invalid input %o', async (overrides, error) => {
    const res = await POST(post(body(overrides)));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error });
    expect(await count('matches')).toBe(0);
  });

  it('returns 400 when the same player is entered twice', async () => {
    const res = await POST(post(body({ team2_player1: { userId: ids.Alex } })));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'All four players must be different people' });
    expect(await count('matches')).toBe(0);
  });

  it('returns 400 and creates no guest when the same new name is in two slots', async () => {
    const users = await count('users');
    const res = await POST(post(body({ team2_player1: 'Zed', team2_player2: 'zed' })));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'All four players must be different people' });
    expect(await count('users')).toBe(users);
    expect(await count('matches')).toBe(0);
  });

  it('returns 500 and leaves no matches row when a player link fails', async () => {
    await db.execute(`
      CREATE TRIGGER fail_last_link BEFORE INSERT ON match_players
      WHEN NEW.team = 2 AND NEW.position = 2
      BEGIN SELECT RAISE(ABORT, 'link failed'); END
    `);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const res = await POST(post(body()));
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: 'Failed to record match' });
      expect(logged).toHaveBeenCalledWith('Failed to record match:', expect.any(Error));
      expect(await count('matches')).toBe(0);
      expect(await count('match_players')).toBe(0);

      const users = await count('users');
      const withGuest = await POST(post(body({ team2_player2: 'Never Saved' })));
      expect(withGuest.status).toBe(500);
      expect(await count('users')).toBe(users);
    } finally {
      await db.execute('DROP TRIGGER IF EXISTS fail_last_link');
    }
  });
  it('records "Ann Lee" and "Ann-Lee" as one guest per account (#62)', async () => {
    const first = await POST(post(body({ team2_player2: { username: 'Ann Lee' } })));
    expect(first.status).toBe(201);
    const guest = (await first.json()).players[3];
    expect(guest.username).toBe('Ann Lee');

    // The web form's { username } and the watch's plain string find the same guest.
    for (const player of [{ username: 'Ann-Lee' }, 'ann  lee', 'ANN_LEE']) {
      const res = await POST(post(body({ team2_player2: player })));
      expect(res.status).toBe(201);
      expect((await res.json()).players[3]).toEqual(guest);
    }

    // Bob's "Ann-Lee" is his own guest, not Alex's.
    const bobToken = await signToken({ userId: ids.Bob, username: 'Bob', email: 'bob@test.com' });
    const bob = await POST(post(body({ team2_player2: 'Ann-Lee' }), bobToken));
    expect(bob.status).toBe(201);
    const bobGuest = (await bob.json()).players[3];
    expect(bobGuest.username).toBe('Ann-Lee');
    expect(bobGuest.id).not.toBe(guest.id);
  });
});

describe('POST /api/matches with an idempotency key', () => {
  it('returns the original match with 200 for a repeat with the same Idempotency-Key', async () => {
    const first = await POST(postWithKey(body(), 'watch-1'));
    expect(first.status).toBe(201);
    const created = await first.json();
    const again = await POST(postWithKey(body({ team1_sets: 0, team2_sets: 3 }), 'watch-1'));
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ ...created, message: 'Match already recorded' });
    expect(await count('matches')).toBe(1);
  });

  it('accepts the key as the client_id body field, matching the header', async () => {
    const first = await POST(post(body({ client_id: 'body-key' })));
    expect(first.status).toBe(201);
    const { matchId } = await first.json();
    const again = await POST(postWithKey(body({ client_id: 'body-key' }), 'body-key'));
    expect(again.status).toBe(200);
    expect((await again.json()).matchId).toBe(matchId);
    expect(await count('matches')).toBe(1);
  });

  it('records two matches for two different keys', async () => {
    expect((await POST(postWithKey(body(), 'k1'))).status).toBe(201);
    expect((await POST(postWithKey(body(), 'k2'))).status).toBe(201);
    expect(await count('matches')).toBe(2);
  });

  it('records a separate match for the same key from another user', async () => {
    const bobToken = await signToken({ userId: ids.Bob, username: 'Bob', email: 'bob@test.com' });
    const mine = await (await POST(postWithKey(body(), 'shared'))).json();
    const res = await POST(postWithKey(body(), 'shared', bobToken));
    expect(res.status).toBe(201);
    expect((await res.json()).matchId).not.toBe(mine.matchId);
    expect(await count('matches')).toBe(2);
  });

  it('records one match for two concurrent submissions with the same key', async () => {
    const responses = await Promise.all([POST(postWithKey(body(), 'race')), POST(postWithKey(body(), 'race'))]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 201]);
    const [a, b] = await Promise.all(responses.map((r) => r.json()));
    expect(a.matchId).toBe(b.matchId);
    expect(await count('matches')).toBe(1);
  });

  it.each([
    ['a key longer than 64 characters', () => postWithKey(body(), 'k'.repeat(65)), 'Idempotency key must be 1 to 64 characters'],
    ['an empty key', () => postWithKey(body(), ''), 'Idempotency key must be 1 to 64 characters'],
    ['a client_id longer than 64 characters', () => post(body({ client_id: 'k'.repeat(65) })), 'Idempotency key must be 1 to 64 characters'],
    ['a client_id that is not a string', () => post(body({ client_id: 7 })), 'client_id must be a string'],
    ['a header and client_id that differ', () => postWithKey(body({ client_id: 'b' }), 'a'), 'Idempotency-Key and client_id must match'],
  ])('returns 400 for %s', async (_label, request, error) => {
    const res = await POST(request());
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error });
    expect(await count('matches')).toBe(0);
  });

  it('accepts a key of exactly 64 characters', async () => {
    expect((await POST(postWithKey(body(), 'k'.repeat(64)))).status).toBe(201);
  });

  it('keeps the key out of the match list', async () => {
    await POST(postWithKey(body(), 'hidden'));
    const { matches } = await (await GET(get())).json();
    expect(matches[0]).not.toHaveProperty('client_id');
  });
});

describe('GET /api/matches', () => {
  it('returns 401 without a session', async () => {
    const res = await GET(get(null));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
  });

  it('returns an empty list when there are no matches', async () => {
    const res = await GET(get());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ matches: [], total: 0, page: 1, pageSize: 50 });
  });

  it('returns recorded matches with all columns and recorded_by', async () => {
    const created = await (await POST(post(body()))).json();
    const res = await GET(get());
    expect(res.status).toBe(200);
    const { matches } = await res.json();
    expect(matches).toEqual([
      {
        id: created.matchId,
        team1_player1: 'Alex',
        team1_player2: 'Bob',
        team2_player1: 'Cara',
        team2_player2: 'Dana',
        team1_sets: 2,
        team2_sets: 1,
        created_by: ids.Alex,
        created_at: expect.any(String),
        recorded_by: 'Alex',
      },
    ]);
  });

  describe('pagination', () => {
    async function seed(n: number): Promise<void> {
      await db.batch(
        Array.from({ length: n }, (_, i) => ({
          sql: `INSERT INTO matches (team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by, created_at)
                VALUES ('Alex', 'Bob', 'Cara', 'Dana', ?, 0, ?, ?)`,
          // Two timestamps only, so ordering relies on the id tie-break.
          args: [i % 7, ids.Alex, i % 2 ? '2026-05-01 10:00:00' : '2026-05-02 10:00:00'],
        })),
        'write'
      );
    }

    it('pages through every match exactly once, newest first', async () => {
      await seed(12);
      const seen: number[] = [];
      for (let page = 1; page <= 3; page++) {
        const res = await GET(get(token, `?page=${page}&pageSize=5`));
        expect(res.status).toBe(200);
        const json = await res.json();
        expect(json).toMatchObject({ total: 12, page, pageSize: 5 });
        expect(json.matches).toHaveLength(page < 3 ? 5 : 2);
        seen.push(...json.matches.map((m: { id: number }) => m.id));
      }
      expect(new Set(seen).size).toBe(12);
      const { rows } = await db.execute('SELECT id FROM matches ORDER BY created_at DESC, id DESC');
      expect(seen).toEqual(rows.map((r) => Number(r.id)));
    });

    it('defaults to the 50 newest matches without query parameters', async () => {
      await seed(52);
      const json = await (await GET(get())).json();
      expect(json).toMatchObject({ total: 52, page: 1, pageSize: 50 });
      expect(json.matches).toHaveLength(50);
    });

    it('caps pageSize above 50', async () => {
      await seed(52);
      const res = await GET(get(token, '?pageSize=51'));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.pageSize).toBe(50);
      expect(json.matches).toHaveLength(50);
    });

    it('returns an empty list with the total for a page past the end', async () => {
      await seed(3);
      const res = await GET(get(token, '?page=2&pageSize=3'));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ matches: [], total: 3, page: 2, pageSize: 3 });
    });

    it.each(['0', '-1', 'abc', '1.5', ''])('returns 400 for page=%j', async (page) => {
      const res = await GET(get(token, `?page=${encodeURIComponent(page)}`));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'page must be a whole number of at least 1' });
    });

    it.each(['0', '-3', 'ten'])('returns 400 for pageSize=%j', async (pageSize) => {
      const res = await GET(get(token, `?pageSize=${pageSize}`));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'pageSize must be a whole number of at least 1' });
    });

    it('checks the session before validating the query', async () => {
      const res = await GET(get(null, '?page=0'));
      expect(res.status).toBe(401);
    });
  });
});

// #179: a guest whose address an older account holds gives a clear 400, not a 500.
describe('POST /api/matches with a guest address that is already taken (#179)', () => {
  it('returns 400 with a clear error and writes nothing', async () => {
    await db.execute({
      sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, 'hash', 0)`,
      args: ['Old Squatter', 'old squatter', guestEmailFor('Guest 1', ids.Alex)],
    });
    const [users, matches] = [await count('users'), await count('matches')];

    const res = await POST(post(body({ team2_player2: 'Guest 1' })));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'The guest name "Guest 1" is not available; choose another name',
    });
    expect(await count('users')).toBe(users);
    expect(await count('matches')).toBe(matches);

    // Another name still records.
    const ok = await POST(post(body({ team2_player2: 'Guest 2' })));
    expect(ok.status).toBe(201);
  });
});
