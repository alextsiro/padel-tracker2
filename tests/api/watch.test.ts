import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { Client } from '@libsql/client';
import { freshDb } from '../helpers';
import { GET as summary } from '@/app/api/watch/summary/route';
import { GET as players } from '@/app/api/watch/players/route';
import { signToken } from '@/lib/auth';
import { recordMatch } from '@/lib/matches';
import { legacyNameKey } from '@/lib/players';

const TEST_SECRET = 'test-secret-0123456789abcdef0123456789';

let db: Client;
const ids: Record<string, number> = {};

async function addUser(name: string): Promise<number> {
  const res = await db.execute({
    sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, 'hash', 0)`,
    args: [name, legacyNameKey(name), `${name.toLowerCase()}@test.com`],
  });
  return Number(res.lastInsertRowid);
}

beforeAll(async () => {
  db = await freshDb();
  for (const name of ['Alex', 'Bob', 'Cara', 'Dana', 'Eve']) ids[name] = await addUser(name);
  await recordMatch(
    db,
    {
      team1_player1: { userId: ids.Alex },
      team1_player2: { userId: ids.Bob },
      team2_player1: { userId: ids.Cara },
      team2_player2: { userId: ids.Dana },
      team1Sets: 2,
      team2Sets: 0,
    },
    ids.Alex
  );
});

beforeEach(() => {
  vi.stubEnv('JWT_SECRET', TEST_SECRET);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function req(path: string, user: string | null): Promise<NextRequest> {
  const headers: Record<string, string> = {};
  if (user) {
    const token = await signToken({ userId: ids[user], username: user, email: `${user.toLowerCase()}@test.com` });
    headers.authorization = `Bearer ${token}`;
  }
  return new NextRequest(`http://test${path}`, { headers });
}

describe('GET /api/watch/summary', () => {
  it('returns 401 without a session', async () => {
    const res = await summary(await req('/api/watch/summary', null));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
  });

  it("returns the caller's standing and the top list", async () => {
    const res = await summary(await req('/api/watch/summary', 'Bob'));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(Buffer.byteLength(text, 'utf8')).toBeLessThan(2048);
    expect(JSON.parse(text)).toEqual({
      me: { rank: 1, played: 1, wins: 1, draws: 0, losses: 0, points: 3 },
      top: [
        { rank: 1, name: 'Alex', points: 3 },
        { rank: 1, name: 'Bob', points: 3 },
        { rank: 3, name: 'Cara', points: 0 },
        { rank: 3, name: 'Dana', points: 0 },
      ],
    });
  });

  it('returns a null rank and zeros for a user with no matches', async () => {
    const res = await summary(await req('/api/watch/summary', 'Eve'));
    expect(res.status).toBe(200);
    expect((await res.json()).me).toEqual({ rank: null, played: 0, wins: 0, draws: 0, losses: 0, points: 0 });
  });
});

describe('GET /api/watch/players', () => {
  it('returns 401 for an invalid token', async () => {
    const res = await players(
      new NextRequest('http://test/api/watch/players', { headers: { authorization: 'Bearer nope' } })
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Invalid token' });
  });

  it('lists the players the caller played with first, without the caller', async () => {
    const res = await players(await req('/api/watch/players', 'Alex'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      players: [
        { id: ids.Bob, name: 'Bob' },
        { id: ids.Cara, name: 'Cara' },
        { id: ids.Dana, name: 'Dana' },
        { id: ids.Eve, name: 'Eve' },
      ],
    });
  });

  it('lists the most active players for a caller with no matches', async () => {
    const res = await players(await req('/api/watch/players', 'Eve'));
    expect(res.status).toBe(200);
    expect((await res.json()).players.map((p: { name: string }) => p.name)).toEqual(['Alex', 'Bob', 'Cara', 'Dana']);
  });
});
