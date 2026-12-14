import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { Client } from '@libsql/client';
import { freshDb, insertMatch } from '../helpers';
import { GET } from '@/app/api/players/[id]/route';
import { signToken } from '@/lib/auth';
import { findOrCreatePlayer } from '@/lib/players';
import { computeLeaderboard } from '@/lib/stats';

const TEST_SECRET = 'test-secret-0123456789abcdef0123456789';

let db: Client;
const ids: Record<string, number> = {};
// Explicit created_at for every match, so the profile's newest-first order
// never depends on whether the inserts crossed a clock second (#154).
const SAME_SECOND = '2026-01-01 12:00:00';

beforeAll(async () => {
  db = await freshDb();
  const res = await db.execute(
    `INSERT INTO users (username, username_key, email, password) VALUES ('Alex', 'alex', 'alex@test.com', 'secret-hash')`
  );
  ids.Alex = Number(res.lastInsertRowid);
  for (const name of ['Bob', 'Cara', 'Dana', 'Idle']) {
    ids[name] = (await findOrCreatePlayer(db, name)).id;
  }
  const names: [string, string, string, string] = ['Alex', 'Bob', 'Cara', 'Dana'];
  const matchId = await insertMatch(db, names, [2, 1], ids.Alex, SAME_SECOND);
  const slots = [
    [1, 1],
    [1, 2],
    [2, 1],
    [2, 2],
  ];
  for (let i = 0; i < 4; i++) {
    await db.execute({
      sql: `INSERT INTO match_players (match_id, user_id, team, position) VALUES (?, ?, ?, ?)`,
      args: [matchId, ids[names[i]], slots[i][0], slots[i][1]],
    });
  }
  // Legacy match with no links: its players only have synthetic negative ids.
  await insertMatch(db, ['Eve', 'Finn', 'Gus', 'Hana'], [0, 2], ids.Alex, SAME_SECOND);
});

beforeEach(() => {
  vi.stubEnv('JWT_SECRET', TEST_SECRET);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function call(id: string, headers: Record<string, string> = {}) {
  const req = new NextRequest(`http://test/api/players/${encodeURIComponent(id)}`, { headers });
  return GET(req, { params: Promise.resolve({ id }) });
}

async function authed(id: string) {
  const token = await signToken({ userId: ids.Alex, username: 'Alex', email: 'alex@test.com' });
  return call(id, { authorization: `Bearer ${token}` });
}

describe('GET /api/players/[id]', () => {
  it('returns 401 without a session', async () => {
    const res = await call(String(ids.Alex));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
  });

  it('returns 401 for an invalid token', async () => {
    const res = await call(String(ids.Alex), { authorization: 'Bearer not-a-token' });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Invalid token' });
  });

  it('returns the profile, matching the leaderboard entry', async () => {
    const res = await authed(String(ids.Alex));
    expect(res.status).toBe(200);
    const body = await res.json();
    const entry = (await computeLeaderboard(db)).find((e) => e.user_id === ids.Alex);
    expect(body.stats).toEqual(entry);
    expect(body.stats).toMatchObject({ matches_played: 1, wins: 1, points: 3 });
    expect(body.player).toEqual({ id: ids.Alex, username: 'Alex', is_guest: false });
    expect(body.recent_matches).toHaveLength(1);
    expect(body.recent_matches[0]).toMatchObject({ result: 'win', partner: { user_id: ids.Bob, username: 'Bob' } });
    expect(body.most_frequent_partner).toMatchObject({ user_id: ids.Bob, matches_played: 1, win_percentage: 100 });
    expect(body.partners).toHaveLength(1);
  });

  it('never returns an email or password', async () => {
    const res = await authed(String(ids.Alex));
    const text = await res.text();
    expect(text).not.toMatch(/email|password|alex@test\.com|secret-hash/);
  });

  it('returns a zero record for a player with no matches', async () => {
    const res = await authed(String(ids.Idle));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.stats).toMatchObject({ user_id: ids.Idle, matches_played: 0, points: 0, win_percentage: 0 });
    expect(body.recent_matches).toEqual([]);
    expect(body.partners).toEqual([]);
    expect(body.most_frequent_partner).toBeNull();
  });

  it('returns 404 for an unknown id', async () => {
    const res = await authed('999999');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Player not found' });
  });

  it('returns 404 for the synthetic id of a legacy player', async () => {
    const gus = (await computeLeaderboard(db)).find((e) => e.player_name === 'Gus');
    expect(gus?.user_id).toBeLessThan(0);
    const res = await authed(String(gus!.user_id));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Player not found' });
  });

  it('lists an unlinked legacy match that the record counts (#86)', async () => {
    // "X" is too short for the player name rules, so a backfill would leave
    // this match unlinked; the leaderboard counts it for Alex by name.
    const legacyId = await insertMatch(db, [' alex ', 'Bob', 'X', 'Eve'], [1, 2], ids.Alex, SAME_SECOND);
    const res = await authed(String(ids.Alex));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.stats).toEqual((await computeLeaderboard(db)).find((e) => e.user_id === ids.Alex));
    expect(body.stats).toMatchObject({ matches_played: 2, wins: 1, losses: 1 });
    expect(body.recent_matches).toHaveLength(2);
    expect(body.recent_matches[0]).toMatchObject({
      match_id: legacyId,
      team: 1,
      result: 'loss',
      partner: { user_id: ids.Bob, username: 'Bob' },
    });
    expect(body.partners).toEqual([
      { user_id: ids.Bob, username: 'Bob', matches_played: 2, wins: 1, draws: 0, losses: 1, win_percentage: 50 },
    ]);
  });

  it.each(['abc', '0', '1.5', '01', '-'])('returns 400 for the invalid id %j', async (id) => {
    const res = await authed(id);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Invalid player id' });
  });
});
