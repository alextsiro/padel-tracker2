import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Client } from '@libsql/client';
import { freshDb, insertMatch } from '../helpers';
import { findOrCreatePlayer } from '../../lib/players';
import { backfillMatchPlayers, computeLeaderboard, type LeaderboardEntry } from '../../lib/stats';

// Guests are hashed at bcrypt cost 4 instead of 10, so creating dozens of
// them stays fast on a busy machine (#122). No test here checks a password.
vi.mock('bcryptjs', () => import('../fast-bcrypt'));

// Own file, so its own database: these tests do not depend on data or order
// from tests/lib/stats.test.ts (#61).
let db: Client;
let creator: number;

beforeAll(async () => {
  db = await freshDb();
  creator = (await findOrCreatePlayer(db, 'DupCreator')).id;
  // Same name twice on one team.
  await insertMatch(db, ['DupIvy', 'DupIvy', 'DupAx', 'DupBo'], [2, 1], creator);
  // Same name on both teams, in different case: counts for team 1, which won.
  await insertMatch(db, ['DupJo', 'DupCy', 'dupjo', 'DupDi'], [2, 0], creator);
  // A normal legacy match so DupJo also has a loss on record.
  await insertMatch(db, ['DupEd', 'DupFi', 'DupJo', 'DupGu'], [1, 0], creator);
});

/** Leaderboard totals by lowercased name, without the (changing) user_id. */
function totals(board: LeaderboardEntry[]): Record<string, Partial<LeaderboardEntry>> {
  return Object.fromEntries(
    board.map((e) => {
      const rest: Partial<LeaderboardEntry> = { ...e };
      delete rest.user_id;
      delete rest.player_name;
      return [e.player_name.toLowerCase(), rest];
    })
  );
}

describe('computeLeaderboard legacy match with a repeated name', () => {
  it('counts the match once for a name listed twice on one team', async () => {
    const board = await computeLeaderboard(db);
    expect(board.find((e) => e.player_name === 'DupIvy')).toMatchObject({
      matches_played: 1,
      wins: 1,
      losses: 0,
      sets_for: 2,
      sets_against: 1,
      points: 3,
    });
  });

  it('counts a name on both teams once, for team 1', async () => {
    const board = await computeLeaderboard(db);
    const jos = board.filter((e) => e.player_name.toLowerCase() === 'dupjo');
    expect(jos).toHaveLength(1);
    expect(jos[0]).toMatchObject({
      player_name: 'DupJo',
      matches_played: 2,
      wins: 1,
      losses: 1,
      sets_for: 2,
      sets_against: 1,
    });
  });

  it('gives the same totals before and after backfillMatchPlayers', async () => {
    const before = totals(await computeLeaderboard(db));
    expect(await backfillMatchPlayers(db)).toBe(3);
    const after = await computeLeaderboard(db);
    expect(after.every((e) => e.user_id > 0)).toBe(true);
    expect(totals(after)).toEqual(before);
  });
});
