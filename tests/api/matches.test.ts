import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { Client } from '@libsql/client';
import { freshDb } from '../helpers';
import { GET, POST } from '@/app/api/matches/route';
import { signToken } from '@/lib/auth';
import { legacyNameKey } from '@/lib/players';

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

  it('accepts plain string player names and the auth_token cookie', async () => {
    const req = new NextRequest('http://test/api/matches', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: `auth_token=${token}` },
      body: JSON.stringify(body({ team1_player1: 'alex', team2_player2: 'Guest One' })),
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
