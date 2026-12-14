import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { Client } from '@libsql/client';
import { freshDb } from '../helpers';
import { DELETE, PATCH } from '@/app/api/matches/[id]/route';
import { signToken } from '@/lib/auth';
import { guestEmailFor, legacyNameKey } from '@/lib/players';
import { recordMatch } from '@/lib/matches';
import { computeLeaderboard } from '@/lib/stats';

const TEST_SECRET = 'test-secret-0123456789abcdef0123456789';

let db: Client;
const ids: Record<string, number> = {};
const tokens: Record<string, string> = {};
let matchId: number;

async function addUser(name: string): Promise<number> {
  const res = await db.execute({
    sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, 'hash', 0)`,
    args: [name, legacyNameKey(name), `${name.toLowerCase()}@test.com`],
  });
  return Number(res.lastInsertRowid);
}

async function count(table: 'matches' | 'match_players'): Promise<number> {
  const { rows } = await db.execute(`SELECT COUNT(*) AS n FROM ${table}`);
  return Number(rows[0].n);
}

async function stats(userId: number): Promise<[number, number] | undefined> {
  const entry = (await computeLeaderboard(db)).find((e) => e.user_id === userId);
  return entry ? [entry.matches_played, entry.wins] : undefined;
}

beforeAll(async () => {
  db = await freshDb();
  for (const name of ['Alex', 'Bob', 'Cara', 'Dana']) ids[name] = await addUser(name);
});

beforeEach(async () => {
  vi.stubEnv('JWT_SECRET', TEST_SECRET);
  for (const name of ['Alex', 'Bob']) {
    tokens[name] = await signToken({ userId: ids[name], username: name, email: `${name.toLowerCase()}@test.com` });
  }
  await db.batch(['DELETE FROM match_players', 'DELETE FROM matches'], 'write');
  ({ matchId } = await recordMatch(
    db,
    {
      team1_player1: { userId: ids.Alex },
      team1_player2: { userId: ids.Bob },
      team2_player1: { userId: ids.Cara },
      team2_player2: { userId: ids.Dana },
      team1Sets: 2,
      team2Sets: 1,
    },
    ids.Alex
  ));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function request(
  method: 'PATCH' | 'DELETE',
  id: string,
  { auth = tokens.Alex, body }: { auth?: string | null; body?: unknown } = {}
): NextRequest {
  const headers: Record<string, string> = {};
  if (auth) headers.authorization = `Bearer ${auth}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  return new NextRequest(`http://test/api/matches/${encodeURIComponent(id)}`, {
    method,
    headers,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

function patch(id: string, opts: { auth?: string | null; body?: unknown } = {}) {
  return PATCH(request('PATCH', id, { body: editBody(), ...opts }), ctx(id));
}

function del(id: string, opts: { auth?: string | null } = {}) {
  return DELETE(request('DELETE', id, opts), ctx(id));
}

function editBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  // Swap Bob and Cara and flip the result.
  return {
    team1_player1: { userId: ids.Alex },
    team1_player2: { userId: ids.Cara },
    team2_player1: { userId: ids.Bob },
    team2_player2: { username: 'Dana' },
    team1_sets: 0,
    team2_sets: 2,
    ...overrides,
  };
}

describe('PATCH /api/matches/[id]', () => {
  it('lets the creator edit players and sets, and the leaderboard reflects it', async () => {
    expect(await stats(ids.Bob)).toEqual([1, 1]);

    const res = await patch(String(matchId));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      message: 'Match updated',
      matchId,
      players: [
        { id: ids.Alex, username: 'Alex' },
        { id: ids.Cara, username: 'Cara' },
        { id: ids.Bob, username: 'Bob' },
        { id: ids.Dana, username: 'Dana' },
      ],
    });

    const { rows } = await db.execute({ sql: 'SELECT * FROM matches WHERE id = ?', args: [matchId] });
    expect(rows[0]).toMatchObject({ team1_player2: 'Cara', team2_player1: 'Bob', team1_sets: 0, team2_sets: 2 });
    expect(await count('match_players')).toBe(4);
    expect(await stats(ids.Bob)).toEqual([1, 1]);
    expect(await stats(ids.Alex)).toEqual([1, 0]);
    expect(await stats(ids.Cara)).toEqual([1, 0]);
  });

  it('accepts the auth_token cookie', async () => {
    const req = new NextRequest(`http://test/api/matches/${matchId}`, {
      method: 'PATCH',
      headers: { cookie: `auth_token=${tokens.Alex}`, 'content-type': 'application/json' },
      body: JSON.stringify(editBody()),
    });
    const res = await PATCH(req, ctx(String(matchId)));
    expect(res.status).toBe(200);
  });

  it('returns 403 for another user and leaves the match unchanged', async () => {
    const res = await patch(String(matchId), { auth: tokens.Bob });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'Only the user who recorded this match can change it' });
    const { rows } = await db.execute({ sql: 'SELECT team1_sets FROM matches WHERE id = ?', args: [matchId] });
    expect(rows[0].team1_sets).toBe(2);
  });

  it('returns 404 for an unknown id', async () => {
    const res = await patch(String(matchId + 1000));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Match not found' });
  });

  it.each(['abc', '0', '-1', '1.5'])('returns 400 for the invalid id %j', async (id) => {
    const res = await patch(id);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Invalid match id' });
  });

  it('returns 401 without a session', async () => {
    const res = await patch(String(matchId), { auth: null });
    expect(res.status).toBe(401);
  });

  it('returns 401 for an invalid token', async () => {
    const res = await patch(String(matchId), { auth: 'not-a-token' });
    expect(res.status).toBe(401);
  });

  it('returns 400 for a body that is not JSON', async () => {
    const res = await patch(String(matchId), { body: 'not json' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Invalid JSON body' });
  });

  it.each([
    [{ team1_player1: undefined }, 'All four players are required'],
    [{ team1_sets: undefined }, 'Sets are required'],
    [{ team1_sets: 'two' }, 'Sets must be valid numbers'],
    [{ team2_sets: -1 }, 'Sets must be non-negative integers'],
    [{ team2_sets: 21 }, 'Sets must be at most 20'],
  ])('returns 400 for invalid input %j', async (overrides, error) => {
    const res = await patch(String(matchId), { body: editBody(overrides) });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error });
  });

  it('returns 400 when the same player is entered twice and keeps the match', async () => {
    const res = await patch(String(matchId), { body: editBody({ team2_player2: { userId: ids.Alex } }) });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'All four players must be different people' });
    expect(await stats(ids.Dana)).toEqual([1, 0]);
  });

  it('returns 500 and keeps the match when the database write fails', async () => {
    await db.execute(`
      CREATE TRIGGER fail_patch_link BEFORE INSERT ON match_players
      BEGIN SELECT RAISE(ABORT, 'link failed'); END
    `);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const res = await patch(String(matchId));
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: 'Failed to update match' });
      expect(logged).toHaveBeenCalled();
    } finally {
      await db.execute('DROP TRIGGER IF EXISTS fail_patch_link');
    }
    expect(await stats(ids.Alex)).toEqual([1, 1]);
  });
});

describe('DELETE /api/matches/[id]', () => {
  it('lets the creator delete the match, and the leaderboard reflects it', async () => {
    expect(await stats(ids.Alex)).toEqual([1, 1]);
    const res = await del(String(matchId));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ message: 'Match deleted', matchId });
    expect(await count('matches')).toBe(0);
    expect(await count('match_players')).toBe(0);
    // No matches left, so Alex drops off the leaderboard.
    expect(await stats(ids.Alex)).toBeUndefined();
  });

  it('returns 403 for another user and deletes nothing', async () => {
    const res = await del(String(matchId), { auth: tokens.Bob });
    expect(res.status).toBe(403);
    expect(await count('matches')).toBe(1);
    expect(await count('match_players')).toBe(4);
  });

  it('returns 404 for an unknown id and for a match deleted already', async () => {
    expect((await del(String(matchId + 1000))).status).toBe(404);
    expect((await del(String(matchId))).status).toBe(200);
    const again = await del(String(matchId));
    expect(again.status).toBe(404);
    expect(await again.json()).toEqual({ error: 'Match not found' });
  });

  it('returns 500 and keeps the match when the database delete fails', async () => {
    await db.execute(`
      CREATE TRIGGER fail_delete BEFORE DELETE ON matches
      BEGIN SELECT RAISE(ABORT, 'delete failed'); END
    `);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const res = await del(String(matchId));
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: 'Failed to delete match' });
      expect(logged).toHaveBeenCalled();
    } finally {
      await db.execute('DROP TRIGGER IF EXISTS fail_delete');
    }
    expect(await count('matches')).toBe(1);
    expect(await count('match_players')).toBe(4);
  });

  it('returns 400 for an invalid id', async () => {
    const res = await del('abc');
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Invalid match id' });
  });

  it('returns 401 without a session', async () => {
    const res = await del(String(matchId), { auth: null });
    expect(res.status).toBe(401);
    expect(await count('matches')).toBe(1);
  });
});

// #179: editing in a guest whose address an older account holds gives a clear 400, not a 500.
describe('PATCH /api/matches/[id] with a guest address that is already taken (#179)', () => {
  it('returns 400 with a clear error and changes nothing', async () => {
    await db.execute({
      sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, 'hash', 0)`,
      args: ['Old Squatter', 'old squatter', guestEmailFor('Guest 1', ids.Alex)],
    });
    const snapshot = async () => ({
      users: Number((await db.execute('SELECT COUNT(*) AS n FROM users')).rows[0].n),
      match: (await db.execute({ sql: 'SELECT * FROM matches WHERE id = ?', args: [matchId] })).rows[0],
      links: (
        await db.execute({
          sql: 'SELECT user_id, team, position FROM match_players WHERE match_id = ? ORDER BY team, position',
          args: [matchId],
        })
      ).rows,
    });
    const before = await snapshot();

    const res = await patch(String(matchId), { body: editBody({ team2_player2: 'Guest 1' }) });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'The guest name "Guest 1" is not available; choose another name',
    });
    expect(await snapshot()).toEqual(before);
  });
});
