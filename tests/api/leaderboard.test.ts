import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { Client } from '@libsql/client';
import { freshDb } from '../helpers';
import { GET } from '@/app/api/leaderboard/route';
import { signToken } from '@/lib/auth';
import { legacyNameKey } from '@/lib/players';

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

function req(headers: Record<string, string> = {}): NextRequest {
  return new NextRequest('http://test/api/leaderboard', { headers });
}

async function authed(): Promise<NextRequest> {
  const token = await signToken({ userId: 1, username: 'Alex', email: 'alex@test.com' });
  return req({ authorization: `Bearer ${token}` });
}

async function addUser(username: string): Promise<number> {
  const res = await db.execute({
    sql: `INSERT INTO users (username, username_key, email, password) VALUES (?, ?, ?, 'x')`,
    args: [username, legacyNameKey(username), `${username.toLowerCase()}@test.com`],
  });
  return Number(res.lastInsertRowid);
}

/** Insert a match and link all four players to it. */
async function addLinkedMatch(
  players: [number, number, number, number],
  names: [string, string, string, string],
  sets: [number, number]
): Promise<void> {
  const res = await db.execute({
    sql: `INSERT INTO matches (team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [...names, ...sets, players[0]],
  });
  const matchId = Number(res.lastInsertRowid);
  const slots = [
    [1, 1],
    [1, 2],
    [2, 1],
    [2, 2],
  ];
  for (let i = 0; i < 4; i++) {
    await db.execute({
      sql: `INSERT INTO match_players (match_id, user_id, team, position) VALUES (?, ?, ?, ?)`,
      args: [matchId, players[i], slots[i][0], slots[i][1]],
    });
  }
}

describe('GET /api/leaderboard', () => {
  it('returns 401 without a session', async () => {
    const res = await GET(req());
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
  });

  it('returns 401 for an invalid token', async () => {
    const res = await GET(req({ authorization: 'Bearer not-a-token' }));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Invalid token' });
  });

  it('returns an empty leaderboard for an empty database', async () => {
    // Clear any rows another test added, so this test does not depend on order.
    await db.batch(['DELETE FROM match_players', 'DELETE FROM matches', 'DELETE FROM users'], 'write');
    const res = await GET(await authed());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ leaderboard: [] });
  });

  it('returns sorted entries for linked and legacy matches', async () => {
    const names: [string, string, string, string] = ['Alex', 'Bob', 'Cara', 'Dana'];
    const ids = [] as number[];
    for (const name of names) ids.push(await addUser(name));
    const players = ids as [number, number, number, number];

    // Alex + Bob beat Cara + Dana 2-1, then draw 1-1.
    await addLinkedMatch(players, names, [2, 1]);
    await addLinkedMatch(players, names, [1, 1]);
    // Legacy match with no match_players rows: counted by name.
    await db.execute({
      sql: `INSERT INTO matches (team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by)
            VALUES ('Eve', 'Finn', 'Gus', 'Hana', 0, 2, ?)`,
      args: [ids[0]],
    });

    const res = await GET(await authed());
    expect(res.status).toBe(200);
    const { leaderboard } = await res.json();

    expect(leaderboard.map((e: { player_name: string }) => e.player_name)).toEqual([
      'Alex',
      'Bob',
      'Gus',
      'Hana',
      'Cara',
      'Dana',
      'Eve',
      'Finn',
    ]);
    expect(leaderboard[0]).toEqual({
      user_id: ids[0],
      player_name: 'Alex',
      matches_played: 2,
      wins: 1,
      draws: 1,
      losses: 0,
      sets_for: 3,
      sets_against: 2,
      set_difference: 1,
      win_percentage: 50,
      points: 4,
    });
    const gus = leaderboard.find((e: { player_name: string }) => e.player_name === 'Gus');
    expect(gus).toMatchObject({ wins: 1, points: 3, set_difference: 2 });
    expect(gus.user_id).toBeLessThan(0);
    const cara = leaderboard.find((e: { player_name: string }) => e.player_name === 'Cara');
    expect(cara).toMatchObject({ losses: 1, draws: 1, points: 1, set_difference: -1 });
  });

  it('returns a 500 JSON error when the production secret is missing', async () => {
    const request = await authed();
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('JWT_SECRET', undefined);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await GET(request);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal server error' });
  });
});
